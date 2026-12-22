import React, { useRef, useState } from "react";
import { apiClient, resolveApiUrl, type CompileApiResponse } from "../api/client";
import type {
  AtsCheckResponse,
  MasterProfile,
  ResumeVariant,
  ThemeConfig,
} from "../types/resume";
import { toCompilableProfile } from "../utils/compileDraft";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  safeScrollTriggerRefresh,
  useGSAP,
} from "../utils/motion";
import { ActionSweepBar } from "./ActionSweepBar";
import styles from "./PdfPreview.module.css";

interface PdfPreviewProps {
  profile: MasterProfile;
  variant: ResumeVariant | null;
  theme: ThemeConfig;
  compileResult: CompileApiResponse | null;
  isCompiling: boolean;
  compileError: string | null;
  onCompileNow: () => void;
}

const AlertIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
  </svg>
);

export const PdfPreview: React.FC<PdfPreviewProps> = ({
  profile,
  variant,
  theme,
  compileResult,
  isCompiling,
  compileError,
  onCompileNow,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const [atsOpen, setAtsOpen] = useState(false);
  const [jobDescription, setJobDescription] = useState("");
  const [atsLoading, setAtsLoading] = useState(false);
  const [atsError, setAtsError] = useState<string | null>(null);
  const [atsResult, setAtsResult] = useState<AtsCheckResponse | null>(null);
  const [compileSweepKey, setCompileSweepKey] = useState(0);

  useGSAP(
    () => {
      if (compileResult || atsResult) {
        setCompileSweepKey((k) => k + 1);
      }
    },
    { scope: panelRef, dependencies: [compileResult, atsResult] }
  );

  useGSAP(
    () => {
      if (!atsOpen) {
        return;
      }
      safeScrollTriggerRefresh();
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-ats-body]", {
          y: 12,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [atsOpen] }
  );

  useGSAP(
    () => {
      if (!atsResult) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-ats-item]", {
          x: -10,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          stagger: STAGGER.tight,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [atsResult] }
  );

  const handleRunAts = async (): Promise<void> => {
    setAtsLoading(true);
    setAtsError(null);
    try {
      const res = await apiClient.runAtsCheck({
        profile: toCompilableProfile(profile),
        variant,
        theme,
        jobDescription: jobDescription.trim() || null,
      });
      setAtsResult(res);
    } catch (err) {
      setAtsError(err instanceof Error ? err.message : "ATS check failed");
    } finally {
      setAtsLoading(false);
    }
  };

  return (
    <section
      ref={panelRef}
      className={styles.panel}
      aria-label="Compiled PDF Preview and ATS Check"
    >
      <div className={styles.toolbar}>
        <h2 className={styles.title}>Compiled LaTeX PDF</h2>
        <div className={styles.btnRow}>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={isCompiling}
            onClick={onCompileNow}
          >
            {isCompiling ? "Compiling..." : "Compile PDF"}
          </button>
          {compileResult && (
            <a
              className={styles.btn}
              href={resolveApiUrl(compileResult.pdfUrl)}
              download="resume.pdf"
            >
              Open / Download PDF
            </a>
          )}
        </div>
      </div>

      <ActionSweepBar
        triggerKey={compileSweepKey}
        loading={isCompiling || atsLoading}
        label={
          isCompiling
            ? "COMPILING LATEX PDF..."
            : atsLoading
              ? "EXTRACTING PDFTOTEXT..."
              : compileResult
                ? compileResult.cacheHit
                  ? "READY • CACHE HIT"
                  : "READY • FRESH COMPILE"
                : "IDLE"
        }
        tone={isCompiling || atsLoading ? "yellow" : "cyan"}
      />

      <div className={styles.statusBar} aria-live="polite" role="status">
        {isCompiling ? (
          <span>Status: Compiling LaTeX via isolated Tectonic worker...</span>
        ) : compileError ? (
          <span>Status: Compilation error — see alert below.</span>
        ) : compileResult ? (
          <>
            <span>
              Status: Ready ({compileResult.pageCount}{" "}
              {compileResult.pageCount === 1 ? "page" : "pages"},{" "}
              {compileResult.compileTimeMs} ms)
            </span>
            <span className={styles.badge}>
              {compileResult.cacheHit ? "CACHE HIT (SHA-256)" : "FRESH COMPILE"}
            </span>
          </>
        ) : (
          <span>Status: Not compiled yet. Click Compile PDF to generate PDF.</span>
        )}
      </div>

      {compileError && (
        <div className={`${styles.alertBox} ${styles.alertError}`} role="alert">
          <AlertIcon />
          <div>
            <strong>Compilation Failed:</strong> {compileError}
          </div>
        </div>
      )}

      {compileResult?.overflowing && (
        <div className={styles.alertBox} role="status">
          <AlertIcon />
          <div>
            <strong>Overflow Warning:</strong> Resume still spans{" "}
            {compileResult.pageCount} pages at Auto-Fit floors. Hide older entries or
            bullets in Variant Manager.
            {compileResult.page2SpillSnippet && (
              <blockquote className={styles.spillQuote}>
                Page 2 spill: {compileResult.page2SpillSnippet}
              </blockquote>
            )}
          </div>
        </div>
      )}

      {compileResult?.underfill && (
        <div className={styles.alertBox} role="status">
          <AlertIcon />
          <div>
            <strong>Underfill Notice:</strong> Page 2 has only{" "}
            {compileResult.page2LineCount ?? "< 6"} lines. Consider trimming 1–2 bullets
            or running Auto-Fit for a clean 1-page resume.
          </div>
        </div>
      )}

      {compileResult ? (
        <iframe
          title="Compiled PDF preview"
          className={styles.frame}
          src={resolveApiUrl(compileResult.pdfUrl)}
        />
      ) : (
        <div className={styles.placeholder}>
          No PDF compiled yet. Instant HTML Preview updates at 60 fps; click{" "}
          <strong>Compile PDF</strong> when ready for exact Tectonic typesetting.
        </div>
      )}

      <div className={styles.atsDrawer}>
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.btn}
            aria-expanded={atsOpen}
            onClick={() => setAtsOpen((prev) => !prev)}
          >
            {atsOpen ? "Hide ATS Text Check" : "Show ATS Text Check"}
          </button>
          {atsResult && (
            <span className={styles.badge}>
              ATS Score: {atsResult.score}/100 ({atsResult.grade})
            </span>
          )}
        </div>

        {atsOpen && (
          <div className={styles.atsBody} data-ats-body>
            <div>
              <label htmlFor="ats-jd-input">
                Optional Job Description (for keyword coverage check)
              </label>
              <textarea
                id="ats-jd-input"
                className={styles.textarea}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste job description text to check matched and missing keywords..."
              />
            </div>

            <div className={styles.btnRow}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={atsLoading}
                onClick={() => {
                  void handleRunAts();
                }}
              >
                {atsLoading ? "Running ATS Check..." : "Run ATS Text Check"}
              </button>
            </div>

            {atsError && (
              <div className={`${styles.alertBox} ${styles.alertError}`} role="alert">
                <AlertIcon />
                <span>{atsError}</span>
              </div>
            )}

            {atsResult && (
              <>
                <p>
                  Extracted {atsResult.wordCount} words across {atsResult.pageCount}{" "}
                  page(s). Extraction clean:{" "}
                  <strong>{atsResult.extractionSuccess ? "Yes" : "Issues found"}</strong>
                </p>
                <ul className={styles.checkList}>
                  {atsResult.checks.map((chk) => (
                    <li key={chk.id} className={styles.checkItem} data-ats-item>
                      <span className={styles.badge}>{chk.severity.toUpperCase()}</span>{" "}
                      <strong>{chk.title}:</strong> {chk.detail}
                    </li>
                  ))}
                </ul>

                {(atsResult.keywordsMatched.length > 0 ||
                  atsResult.keywordsMissing.length > 0) && (
                  <div>
                    <p>
                      <strong>Matched Keywords:</strong>{" "}
                      {atsResult.keywordsMatched.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>Missing Keywords:</strong>{" "}
                      {atsResult.keywordsMissing.join(", ") || "None"}
                    </p>
                  </div>
                )}

                <details>
                  <summary>Extracted pdftotext Reading-Order Preview</summary>
                  <pre className={styles.previewPre}>
                    {atsResult.extractedTextPreview || "(empty)"}
                  </pre>
                </details>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
