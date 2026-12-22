import React, { useEffect, useId, useRef, useState } from "react";
import { apiClient, resolveApiUrl, type CompileApiResponse } from "../api/client";
import type { MasterProfile, ResumeVariant, ThemeConfig } from "../types/resume";
import { toCompilableProfile } from "../utils/compileDraft";
import {
  DUR,
  EASE_OUT,
  EASE_SNAP,
  MOTION_CONDITIONS,
  gsap,
  useGSAP,
} from "../utils/motion";
import { ActionSweepBar } from "./ActionSweepBar";
import styles from "./Panels.module.css";

interface ExportPrivacyBarProps {
  profile: MasterProfile;
  variants: ResumeVariant[];
  activeVariant: ResumeVariant | null;
  theme: ThemeConfig;
  compileResult: CompileApiResponse | null;
  onSyncWorkspace: () => Promise<void>;
  onEnsureCompiled: () => Promise<CompileApiResponse | null>;
  onImportBackupJson: (data: {
    profile: MasterProfile;
    variants?: ResumeVariant[];
    theme?: ThemeConfig;
  }) => void;
  onDeleteAllData: () => Promise<void>;
}

function toSafeFileBase(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  return (cleaned || "resume").slice(0, 48).toLowerCase();
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ExportPrivacyBar: React.FC<ExportPrivacyBarProps> = ({
  profile,
  variants,
  activeVariant,
  theme,
  compileResult,
  onSyncWorkspace,
  onEnsureCompiled,
  onImportBackupJson,
  onDeleteAllData,
}) => {
  const importInputId = useId();
  const deleteTitleId = useId();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionKey, setActionKey] = useState(0);
  const [actionLabel, setActionLabel] = useState("EXPORT READY");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const barRef = useRef<HTMLElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useGSAP(
    () => {
      if (!confirmOpen) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        if (confirmDialogRef.current) {
          gsap.from(confirmDialogRef.current, {
            y: 16,
            scale: 0.985,
            autoAlpha: 0,
            duration: DUR.fast,
            ease: EASE_SNAP,
            clearProps: "transform,opacity,visibility",
          });
        }
        gsap.from("[data-confirm-backdrop]", {
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          clearProps: "opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: barRef, dependencies: [confirmOpen] }
  );

  useEffect(() => {
    if (!confirmOpen) {
      return;
    }
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = confirmDialogRef.current;
    const getFocusables = (): HTMLElement[] =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];
    getFocusables()[0]?.focus();

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        setConfirmOpen(false);
        return;
      }
      if (e.key === "Tab") {
        const items = getFocusables();
        if (items.length === 0) {
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prevFocusRef.current?.focus();
    };
  }, [confirmOpen]);

  const handleDownloadPdf = async (): Promise<void> => {
    setBusy(true);
    setActionLabel("DOWNLOADING PDF...");
    setStatusMessage(null);
    try {
      const compiled = compileResult ?? (await onEnsureCompiled());
      if (!compiled) {
        setStatusMessage("Unable to compile PDF for download.");
        return;
      }
      const resp = await fetch(resolveApiUrl(compiled.pdfUrl), {
        credentials: "include",
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      triggerBlobDownload(blob, `${toSafeFileBase(profile.fullName)}-resume.pdf`);
      setActionLabel("PDF DOWNLOADED");
      setActionKey((k) => k + 1);
      setStatusMessage("Downloaded compiled PDF.");
    } catch (err) {
      setActionLabel("DOWNLOAD FAILED");
      setStatusMessage(err instanceof Error ? err.message : "PDF download failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTex = async (): Promise<void> => {
    setBusy(true);
    setActionLabel("EXPORTING .TEX...");
    setStatusMessage(null);
    try {
      const { blob, filename } = await apiClient.exportTex({
        profile: toCompilableProfile(profile),
        variant: activeVariant,
        theme,
      });
      triggerBlobDownload(blob, filename);
      setActionLabel(".TEX DOWNLOADED");
      setActionKey((k) => k + 1);
      setStatusMessage("Downloaded Overleaf-compatible .tex source.");
    } catch (err) {
      setActionLabel(".TEX FAILED");
      setStatusMessage(err instanceof Error ? err.message : ".tex export failed");
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = (): void => {
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      profile,
      variants,
      theme,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    triggerBlobDownload(blob, `${toSafeFileBase(profile.fullName)}-backup.json`);
    setActionLabel("JSON EXPORTED");
    setActionKey((k) => k + 1);
    setStatusMessage("Exported JSON backup.");
  };

  const handleImportJson = async (file: File): Promise<void> => {
    setActionLabel("IMPORTING .JSON...");
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        profile?: MasterProfile;
        variants?: ResumeVariant[];
        theme?: ThemeConfig;
      };
      if (!parsed.profile || typeof parsed.profile.fullName !== "string") {
        throw new Error("Invalid resume JSON backup format.");
      }
      const validTheme =
        parsed.theme && typeof parsed.theme === "object" && !Array.isArray(parsed.theme)
          ? parsed.theme
          : undefined;
      onImportBackupJson({
        profile: parsed.profile,
        variants: Array.isArray(parsed.variants) ? parsed.variants : undefined,
        theme: validTheme,
      });
      setActionLabel("JSON IMPORTED");
      setActionKey((k) => k + 1);
      setStatusMessage("Restored workspace from JSON backup.");
    } catch (err) {
      setActionLabel("IMPORT FAILED");
      setStatusMessage(err instanceof Error ? err.message : "JSON import failed");
    }
  };

  return (
    <section
      ref={barRef}
      className={styles.panel}
      aria-label="Export and Privacy Controls"
    >
      <ActionSweepBar
        triggerKey={actionKey}
        loading={busy}
        label={actionLabel}
        tone={actionLabel.includes("FAILED") ? "coral" : busy ? "yellow" : "green"}
      />
      <div className={styles.row}>
        <h2 className={styles.title}>Export &amp; Data Controls</h2>
        <div className={styles.btnGroup}>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={busy}
            onClick={() => {
              void handleDownloadPdf();
            }}
          >
            Download .pdf
          </button>
          <button
            type="button"
            className={styles.btn}
            disabled={busy}
            onClick={() => {
              void handleDownloadTex();
            }}
          >
            Download .tex
          </button>
          <button type="button" className={styles.btn} onClick={handleExportJson}>
            Export .json
          </button>
          <label className={`${styles.btn} ${styles.fileLabel}`} htmlFor={importInputId}>
            Import .json
            <input
              id={importInputId}
              className="sr-only"
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) {
                  void handleImportJson(file);
                }
              }}
            />
          </label>
          <button
            type="button"
            className={styles.btn}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setActionLabel("SAVING WORKSPACE...");
              onSyncWorkspace()
                .then(() => {
                  setActionLabel("WORKSPACE SAVED");
                  setActionKey((k) => k + 1);
                  setStatusMessage("Workspace saved to server.");
                })
                .catch((err) => {
                  setActionLabel("SAVE FAILED");
                  setStatusMessage(
                    err instanceof Error ? err.message : "Workspace save failed"
                  );
                })
                .finally(() => setBusy(false));
            }}
          >
            Save Workspace
          </button>
          <button
            type="button"
            className={styles.btnDanger}
            disabled={busy}
            onClick={() => setConfirmOpen(true)}
          >
            Delete My Data
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className={styles.hint} aria-live="polite" role="status">
          {statusMessage}
        </div>
      )}

      {confirmOpen && (
        <div className={styles.backdrop} role="presentation" data-confirm-backdrop>
          <div
            ref={confirmDialogRef}
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteTitleId}
          >
            <h3 id={deleteTitleId} className={styles.title}>
              Confirm Delete My Data
            </h3>
            <p className={styles.hint}>
              This permanently clears your browser localStorage, deletes your server
              workspace, deletes all saved snapshots, and removes unreferenced cached PDF
              artifacts from disk. This action cannot be undone.
            </p>
            <div className={styles.btnGroup}>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setActionLabel("DELETING ALL DATA...");
                  onDeleteAllData()
                    .then(() => {
                      setConfirmOpen(false);
                      setActionLabel("DATA WIPED");
                      setActionKey((k) => k + 1);
                      setStatusMessage("All local and server data permanently deleted.");
                    })
                    .catch((err) => {
                      setActionLabel("DELETE FAILED");
                      setStatusMessage(
                        err instanceof Error ? err.message : "Delete failed"
                      );
                    })
                    .finally(() => setBusy(false));
                }}
              >
                Permanently Delete All Data
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
