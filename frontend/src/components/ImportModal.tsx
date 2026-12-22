import React, { useEffect, useRef, useState } from "react";
import { apiClient, type ImportResponse } from "../api/client";
import { createSampleProfile, createStarterProfile } from "../state/useResumeStore";
import type { MasterProfile } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  EASE_SNAP,
  MOTION_CONDITIONS,
  gsap,
  useGSAP,
} from "../utils/motion";
import styles from "./Panels.module.css";

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyProfile: (profile: MasterProfile) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onApplyProfile,
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ImportResponse | null>(null);

  useGSAP(
    () => {
      if (!isOpen) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        if (backdropRef.current) {
          gsap.from(backdropRef.current, {
            autoAlpha: 0,
            duration: DUR.micro,
            ease: EASE_OUT,
            clearProps: "opacity,visibility",
          });
        }
        if (dialogRef.current) {
          gsap.from(dialogRef.current, {
            y: 18,
            scale: 0.985,
            autoAlpha: 0,
            duration: DUR.fast,
            ease: EASE_SNAP,
            clearProps: "transform,opacity,visibility",
          });
        }
      });
      return () => mm.revert();
    },
    { scope: backdropRef, dependencies: [isOpen] }
  );

  useGSAP(
    () => {
      if (!draft) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-import-draft]", {
          y: 12,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: backdropRef, dependencies: [draft] }
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialog = dialogRef.current;
    const focusables = dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    focusables?.[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab" && dialog) {
        const items = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (items.length === 0) {
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleFileImport = async (file: File): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.importResumeFile(file);
      setDraft(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse resume file");
    } finally {
      setLoading(false);
    }
  };

  const handlePasteParse = async (): Promise<void> => {
    if (!pasteText.trim()) {
      setError("Paste plain text or LaTeX source first.");
      return;
    }
    const file = new File([pasteText], "pasted-resume.txt", { type: "text/plain" });
    await handleFileImport(file);
  };

  return (
    <div ref={backdropRef} className={styles.backdrop} role="presentation">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
      >
        <div className={styles.row}>
          <h2 id="import-modal-title" className={styles.title}>
            Start or Import Resume
          </h2>
          <button type="button" className={styles.btn} onClick={onClose}>
            Close
          </button>
        </div>

        <p className={styles.hint}>
          Non-destructive cold-start parser: review the parsed draft below before
          replacing your current workspace.
        </p>

        <div className={styles.btnGroup}>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              setError(null);
              setDraft({
                profile: createSampleProfile(),
                warnings: ["Loaded sample engineering resume draft."],
                detectedFormat: "sample",
              });
            }}
          >
            Preview Sample Resume
          </button>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              setError(null);
              const blank = createStarterProfile();
              blank.fullName = "";
              blank.headline = null;
              blank.email = null;
              blank.location = null;
              blank.links = [];
              blank.sections = [];
              setDraft({
                profile: blank,
                warnings: ["Blank starter profile ready."],
                detectedFormat: "blank",
              });
            }}
          >
            Preview Blank Profile
          </button>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="import-file-input">
            Upload PDF, .tex, or .txt Resume (max 2 MB)
          </label>
          <input
            id="import-file-input"
            className={styles.input}
            type="file"
            accept=".pdf,.tex,.txt,application/pdf,text/plain"
            disabled={loading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) {
                void handleFileImport(file);
              }
            }}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="import-paste-textarea">
            Or Paste Plain Text / .tex Content
          </label>
          <textarea
            id="import-paste-textarea"
            className={styles.textarea}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste resume text or LaTeX here..."
          />
          <div>
            <button
              type="button"
              className={styles.btn}
              disabled={loading}
              onClick={() => {
                void handlePasteParse();
              }}
            >
              {loading ? "Parsing..." : "Parse Pasted Text"}
            </button>
          </div>
        </div>

        {error && (
          <div className={`${styles.alert} ${styles.alertError}`} role="alert">
            <strong>Import Error:</strong> {error}
          </div>
        )}

        {draft && (
          <div className={styles.diffCard} data-import-draft>
            <strong>
              Draft Preview ({draft.detectedFormat.toUpperCase()})
            </strong>
            <p className={styles.hint}>
              Name: <strong>{draft.profile.fullName || "(empty)"}</strong> | Email:{" "}
              {draft.profile.email || "(none)"} | Sections:{" "}
              {draft.profile.sections.length}
            </p>
            {draft.warnings.length > 0 && (
              <ul className={styles.list}>
                {draft.warnings.map((w, i) => (
                  <li key={i} className={styles.hint}>
                    Notice: {w}
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.btnGroup}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => {
                  onApplyProfile(draft.profile);
                  setDraft(null);
                  onClose();
                }}
              >
                Apply Imported Draft
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setDraft(null)}
              >
                Discard Draft
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
