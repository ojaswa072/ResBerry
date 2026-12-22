import React, { useRef, useState } from "react";
import { apiClient, type AiPatchApiResponse } from "../api/client";
import type { AiTaskType, MasterProfile, ResumeVariant } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  useGSAP,
} from "../utils/motion";
import styles from "./Panels.module.css";

interface AiEditPanelProps {
  aiEnabled: boolean;
  profile: MasterProfile;
  activeVariant: ResumeVariant | null;
  onApplyPatchedState: (
    nextProfile: MasterProfile,
    nextVariant: ResumeVariant | null
  ) => void;
}

export const AiEditPanel: React.FC<AiEditPanelProps> = ({
  aiEnabled,
  profile,
  activeVariant,
  onApplyPatchedState,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const [consentGranted, setConsentGranted] = useState(false);
  const [task, setTask] = useState<AiTaskType>("improve_bullets");
  const [instructions, setInstructions] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiPatchApiResponse | null>(null);
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set());

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from(panelRef.current, {
          y: 14,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef }
  );

  useGSAP(
    () => {
      if (!proposal) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-diff-card]", {
          y: 12,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          stagger: STAGGER.tight,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [proposal] }
  );

  const handleRequestPatch = async (): Promise<void> => {
    if (!aiEnabled || !consentGranted) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.requestAiPatch({
        consentGranted: true,
        task,
        profile,
        variant: activeVariant,
        userInstructions: instructions.trim() || null,
        jobDescription: jobDescription.trim() || null,
      });
      setProposal(res);
      setSelectedIndexes(new Set(res.patches.map((_, idx) => idx)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI patch request failed");
    } finally {
      setLoading(false);
    }
  };

  const applyIndexes = async (indexes: number[]): Promise<void> => {
    if (!proposal || indexes.length === 0) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const chosen = indexes.map((i) => proposal.patches[i]).filter(Boolean);
      const res = await apiClient.applyAiPatch({
        profile,
        variant: activeVariant,
        patches: chosen,
      });
      onApplyPatchedState(res.profile, res.variant ?? activeVariant);
      setProposal(null);
      setSelectedIndexes(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply selected patches");
    } finally {
      setLoading(false);
    }
  };

  const rejectIndex = (idx: number): void => {
    if (!proposal) {
      return;
    }
    const nextPatches = proposal.patches.filter((_, i) => i !== idx);
    const nextDiffs = proposal.diffs.filter((_, i) => i !== idx);
    if (nextPatches.length === 0) {
      setProposal(null);
      setSelectedIndexes(new Set());
      return;
    }
    setProposal({ ...proposal, patches: nextPatches, diffs: nextDiffs });
    setSelectedIndexes(new Set(nextPatches.map((_, i) => i)));
  };

  return (
    <section
      ref={panelRef}
      className={styles.panel}
      aria-label="Optional AI Patch Assistant"
    >
      <div className={styles.row}>
        <h2 className={styles.title}>Optional AI Patch Assistant</h2>
        <span className={styles.hint}>
          Status: {aiEnabled ? "Configured (Opt-in)" : "Disabled (No AI key configured)"}
        </span>
      </div>

      {!aiEnabled ? (
        <div className={styles.alert}>
          <strong>AI Disabled:</strong> No <code>AI_PROVIDER</code> /{" "}
          <code>AI_API_KEY</code> is configured on the server. The resume builder
          works 100% offline without AI.
        </div>
      ) : (
        <>
          <div className={styles.alert}>
            <strong>Privacy Disclosure:</strong> Submitting an AI request sends your
            current resume JSON and any pasted job description to the configured LLM
            provider. The AI returns RFC 6902 JSON Patches only — never raw LaTeX —
            and nothing changes until you review and accept.
          </div>

          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={consentGranted}
              onChange={(e) => setConsentGranted(e.target.checked)}
            />
            <span>
              I explicitly consent to sending this resume draft to the configured AI
              provider for patch suggestions.
            </span>
          </label>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="ai-task-select">
              Editing Goal
            </label>
            <select
              id="ai-task-select"
              className={styles.select}
              value={task}
              onChange={(e) => setTask(e.target.value as AiTaskType)}
            >
              <option value="improve_bullets">Improve Bullet Clarity</option>
              <option value="tailor_to_jd">Tailor to Job Description</option>
              <option value="fix_ats_issues">Fix ATS Structure Issues</option>
              <option value="condense_to_one_page">Condense to 1 Page</option>
            </select>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="ai-instructions">
              Instructions
            </label>
            <textarea
              id="ai-instructions"
              className={styles.textarea}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Tighten experience bullets without inventing any metrics."
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="ai-jd">
              Optional Job Description
            </label>
            <textarea
              id="ai-jd"
              className={styles.textarea}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste target job description (optional)..."
            />
          </div>

          <div className={styles.btnGroup}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={!consentGranted || loading}
              onClick={() => {
                void handleRequestPatch();
              }}
            >
              {loading ? "Generating Patch..." : "Propose RFC 6902 Patch"}
            </button>
          </div>
        </>
      )}

      {error && (
        <div className={`${styles.alert} ${styles.alertError}`} role="alert">
          <strong>AI Patch Error:</strong> {error}
        </div>
      )}

      {proposal && (
        <div className={styles.field}>
          <div className={styles.row}>
            <strong>
              Proposed Patch ({proposal.provider} / {proposal.model}):{" "}
              {proposal.summary}
            </strong>
            <div className={styles.btnGroup}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={loading}
                onClick={() => {
                  void applyIndexes(proposal.patches.map((_, i) => i));
                }}
              >
                Accept All
              </button>
              <button
                type="button"
                className={styles.btn}
                disabled={loading || selectedIndexes.size === 0}
                onClick={() => {
                  void applyIndexes(Array.from(selectedIndexes));
                }}
              >
                Accept Selected ({selectedIndexes.size})
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setProposal(null);
                  setSelectedIndexes(new Set());
                }}
              >
                Reject All
              </button>
            </div>
          </div>

          {proposal.diffs.map((diff, idx) => {
            const checked = selectedIndexes.has(idx);
            return (
              <div
                key={`${diff.path}-${idx}`}
                className={styles.diffCard}
                data-diff-card
              >
                <div className={styles.row}>
                  <label className={styles.checkLabel}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={checked}
                      onChange={(e) => {
                        setSelectedIndexes((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) {
                            next.add(idx);
                          } else {
                            next.delete(idx);
                          }
                          return next;
                        });
                      }}
                    />
                    <span>
                      <strong>Operation:</strong> {diff.op.toUpperCase()} |{" "}
                      <strong>Pointer:</strong> <code>{diff.path}</code>
                    </span>
                  </label>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => rejectIndex(idx)}
                  >
                    Reject
                  </button>
                </div>
                <div>
                  <span className={styles.label}>Before:</span>
                  <pre className={styles.diffCode}>
                    {JSON.stringify(diff.before, null, 2)}
                  </pre>
                </div>
                <div>
                  <span className={styles.label}>After:</span>
                  <pre className={styles.diffCode}>
                    {JSON.stringify(diff.after, null, 2)}
                  </pre>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
