import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { apiClient, type CompileApiResponse } from "./api/client";
import styles from "./App.module.css";
import { ExportPrivacyBar } from "./components/ExportPrivacyBar";
import { HomePage } from "./components/HomePage";
import { HtmlPreview } from "./components/HtmlPreview";
import { PdfPreview } from "./components/PdfPreview";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { StyleControls } from "./components/StyleControls";
import { VariantManager } from "./components/VariantManager";
import { WizardForm } from "./components/WizardForm";
import {
  useResumeStore,
  type ColorSchemePreference,
} from "./state/useResumeStore";
import type { Snapshot } from "./types/resume";
import { toCompilableProfile } from "./utils/compileDraft";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  gsap,
  safeScrollTriggerRefresh,
  useGSAP,
} from "./utils/motion";
import {
  navigateTo,
  parseLocation,
  type AppRoute,
  type WizardStepId,
} from "./utils/router";

const ImportModal = lazy(() =>
  import("./components/ImportModal").then((m) => ({ default: m.ImportModal }))
);
const AiEditPanel = lazy(() =>
  import("./components/AiEditPanel").then((m) => ({ default: m.AiEditPanel }))
);
const HistoryDrawer = lazy(() =>
  import("./components/HistoryDrawer").then((m) => ({ default: m.HistoryDrawer }))
);

type PreviewTab = "html" | "pdf";
const PREVIEW_TABS: readonly PreviewTab[] = ["html", "pdf"];

export const App: React.FC = () => {
  const store = useResumeStore();

  const [locationState, setLocationState] = useState(() => parseLocation());
  const route = locationState.route;
  const activeStep: WizardStepId = locationState.step ?? "basics";

  const [previewTab, setPreviewTab] = useState<PreviewTab>("html");
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [aiEnabled, setAiEnabled] = useState(false);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [compileResult, setCompileResult] = useState<CompileApiResponse | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const appShellRef = useRef<HTMLDivElement | null>(null);
  const routeStageRef = useRef<HTMLDivElement | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const compileAbortRef = useRef<AbortController | null>(null);
  const skipAutoCompileThemeRef = useRef<string | null>(null);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  // Sync browser Back/Forward with React route state
  useEffect(() => {
    const onPopState = (): void => {
      setLocationState(parseLocation());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handleNavigate = useCallback(
    (nextRoute: AppRoute, step?: WizardStepId | null) => {
      const next = navigateTo(nextRoute, { step });
      setLocationState(next);
      window.scrollTo({ top: 0, behavior: "auto" });
      safeScrollTriggerRefresh();
    },
    []
  );

  const handleWizardStepChange = useCallback((step: WizardStepId) => {
    const next = navigateTo("/editor", { step, replace: true });
    setLocationState(next);
    safeScrollTriggerRefresh();
  }, []);

  // Global crisp millisecond click micro-feedback on buttons & tabs
  useGSAP(
    (_, contextSafe) => {
      const root = appShellRef.current;
      if (!root || !contextSafe) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        const onPointerDown = contextSafe((event: Event) => {
          const target = event.target as HTMLElement | null;
          const btn = target?.closest<HTMLElement>(
            "button:not(:disabled), [role='tab'], a[data-hero-cta]"
          );
          if (!btn) {
            return;
          }
          gsap.fromTo(
            btn,
            { scale: 0.965 },
            {
              scale: 1,
              duration: 0.16,
              ease: "power2.out",
              overwrite: true,
              clearProps: "transform",
            }
          );
        });
        root.addEventListener("pointerdown", onPointerDown);
        return () => {
          root.removeEventListener("pointerdown", onPointerDown);
        };
      });
      return () => mm.revert();
    },
    { scope: appShellRef }
  );

  // Route transition animation + ScrollTrigger refresh
  useGSAP(
    () => {
      safeScrollTriggerRefresh();
      const target = routeStageRef.current;
      if (!target) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from(target, {
          y: 14,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          overwrite: true,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: appShellRef, dependencies: [route] }
  );

  // Preview tab transition animation (HTML <-> PDF)
  const isFirstPreviewRun = useRef(true);
  useGSAP(
    () => {
      if (route === "/" || !previewStageRef.current) {
        return;
      }
      if (isFirstPreviewRun.current) {
        isFirstPreviewRun.current = false;
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from(previewStageRef.current, {
          x: previewTab === "pdf" ? 16 : -16,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          overwrite: true,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: appShellRef, dependencies: [previewTab, route] }
  );

  const handleTablistKeyDown = <T extends string>(
    event: React.KeyboardEvent<HTMLDivElement>,
    tabs: readonly T[],
    current: T,
    onSelect: (tab: T) => void,
    idPrefix: string
  ): void => {
    const idx = tabs.indexOf(current);
    let nextIdx = -1;
    if (event.key === "ArrowRight") {
      nextIdx = (idx + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = tabs.length - 1;
    }
    if (nextIdx >= 0) {
      event.preventDefault();
      const nextTab = tabs[nextIdx];
      onSelect(nextTab);
      document.getElementById(`${idPrefix}-tab-${nextTab}`)?.focus();
    }
  };

  // Load capability metadata and existing server workspace if present.
  useEffect(() => {
    const controller = new AbortController();

    apiClient
      .fetchMetaOptions(controller.signal)
      .then((meta) => setAiEnabled(meta.aiEnabled))
      .catch(() => {
        // Offline/dev fallback keeps AI disabled
      });

    apiClient
      .getWorkspace(controller.signal)
      .then((ws) => {
        setSnapshots(ws.snapshots);
        if (ws.exists) {
          store.hydrateFromServer({
            profile: ws.profile,
            variants: ws.variants,
            activeVariantId: ws.activeVariantId,
            theme: ws.theme,
          });
        }
      })
      .catch(() => {
        // Guest-first localStorage state remains active if API is offline
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runCompile = useCallback(
    async (options: { autofit?: boolean } = {}): Promise<CompileApiResponse | null> => {
      if (!store.profile.fullName.trim()) {
        setCompileError("Full Name is required before compiling PDF.");
        return null;
      }

      compileAbortRef.current?.abort();
      const controller = new AbortController();
      compileAbortRef.current = controller;

      setIsCompiling(true);
      setCompileError(null);

      try {
        const useAutofit = Boolean(options.autofit) && store.targetPages !== "auto";
        const res = await apiClient.compileResume(
          {
            profile: toCompilableProfile(store.profile),
            variant: store.activeVariant,
            theme: store.theme,
          },
          {
            autofit: useAutofit,
            targetPages: store.targetPages === "2" ? "2" : "1",
          },
          controller.signal
        );

        setCompileResult(res);
        if (useAutofit && res.adjustedTheme) {
          skipAutoCompileThemeRef.current = JSON.stringify(res.adjustedTheme);
          store.setTheme(res.adjustedTheme);
          announce(
            res.overflowing
              ? "Auto-Fit reached floor limits; resume still overflows."
              : `Auto-Fit converged to ${res.pageCount} page.`
          );
        } else {
          announce(
            res.cacheHit
              ? `PDF served from SHA-256 cache (${res.pageCount} page${res.pageCount === 1 ? "" : "s"}).`
              : `PDF compiled in ${res.compileTimeMs} ms (${res.pageCount} page${res.pageCount === 1 ? "" : "s"}).`
          );
        }
        return res;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return null;
        }
        const msg = err instanceof Error ? err.message : "Compilation failed";
        setCompileError(msg);
        announce(`Compilation failed: ${msg}`);
        return null;
      } finally {
        if (compileAbortRef.current === controller) {
          setIsCompiling(false);
        }
      }
    },
    [
      announce,
      store.activeVariant,
      store.profile,
      store.targetPages,
      store.theme,
      store.setTheme,
    ]
  );

  // Debounced 650ms auto-compile when on workspace routes and not in manual mode
  useEffect(() => {
    if (store.lowBandwidthMode || route === "/") {
      return;
    }
    const serializedTheme = JSON.stringify(store.theme);
    if (skipAutoCompileThemeRef.current === serializedTheme) {
      skipAutoCompileThemeRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      void runCompile();
    }, 650);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    route,
    store.lowBandwidthMode,
    store.profile,
    store.activeVariant,
    store.theme,
    runCompile,
  ]);

  useEffect(() => {
    return () => {
      compileAbortRef.current?.abort();
    };
  }, []);

  const handleSyncWorkspace = async (): Promise<void> => {
    const res = await apiClient.saveWorkspace({
      profile: toCompilableProfile(store.profile),
      variants: store.variants,
      activeVariantId: store.activeVariantId,
      theme: store.theme,
    });
    setSnapshots(res.snapshots);
    announce("Workspace saved to server.");
  };

  const handleSaveSnapshot = async (label: string): Promise<void> => {
    setHistoryBusy(true);
    try {
      const created = await apiClient.createSnapshot({
        label,
        profile: toCompilableProfile(store.profile),
        variant: store.activeVariant,
        theme: store.theme,
      });
      setSnapshots((prev) => [created, ...prev]);
      announce(`Saved snapshot ${created.label}.`);
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string): Promise<void> => {
    setHistoryBusy(true);
    try {
      const ws = await apiClient.restoreSnapshot(snapshotId);
      setSnapshots(ws.snapshots);
      store.hydrateFromServer({
        profile: ws.profile,
        variants: ws.variants,
        activeVariantId: ws.activeVariantId,
        theme: ws.theme,
      });
      announce("Snapshot restored.");
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleDeleteAllData = async (): Promise<void> => {
    await apiClient.deleteWorkspace();
    store.clearLocalData();
    setSnapshots([]);
    setCompileResult(null);
    setCompileError(null);
    announce("All local and server resume data permanently deleted.");
  };

  const handleToggleAi = (): void => {
    setAiOpen((prev) => {
      const next = !prev;
      if (next && route === "/") {
        handleNavigate("/editor", activeStep);
      }
      return next;
    });
  };

  const handleToggleHistory = (): void => {
    setHistoryOpen((prev) => {
      const next = !prev;
      if (next && route === "/") {
        handleNavigate("/editor", activeStep);
      }
      return next;
    });
  };

  const stylePanel = (
    <StyleControls
      theme={store.theme}
      targetPages={store.targetPages}
      lowBandwidthMode={store.lowBandwidthMode}
      isCompiling={isCompiling}
      onChangeTheme={store.setTheme}
      onChangeTargetPages={store.setTargetPages}
      onToggleLowBandwidth={store.setLowBandwidthMode}
      onRunAutofit={() => {
        setPreviewTab("pdf");
        void runCompile({ autofit: true });
      }}
    />
  );

  const exportBar = (
    <ExportPrivacyBar
      profile={store.profile}
      variants={store.variants}
      activeVariant={store.activeVariant}
      theme={store.theme}
      compileResult={compileResult}
      onSyncWorkspace={handleSyncWorkspace}
      onEnsureCompiled={() => runCompile()}
      onImportBackupJson={(data) => {
        store.restoreBackup(data);
        announce("Imported JSON backup into workspace.");
      }}
      onDeleteAllData={handleDeleteAllData}
    />
  );

  const routeMeta =
    route === "/variants"
      ? { label: "VARIANTS MANAGER", hint: "Role-specific views without duplicating master data." }
      : route === "/style"
        ? { label: "STYLE & AUTO-FIT", hint: "3 ATS templates, 12 bundled fonts, bounded 10-step fit." }
        : { label: "9-STEP EDITOR", hint: "Guest-first local autosave with live 60 fps preview." };

  return (
    <div ref={appShellRef} className={styles.shell}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <div className="sr-only" aria-live="polite" role="status">
        {announcement}
      </div>

      <SiteHeader
        route={route}
        variantCount={store.variants.length}
        aiOpen={aiOpen}
        historyOpen={historyOpen}
        colorScheme={store.colorScheme}
        onNavigate={handleNavigate}
        onOpenImport={() => setImportOpen(true)}
        onToggleAi={handleToggleAi}
        onToggleHistory={handleToggleHistory}
        onChangeColorScheme={(next: ColorSchemePreference) =>
          store.setColorScheme(next)
        }
      />

      <div ref={routeStageRef} className={styles.mainWrap}>
        {route === "/" ? (
          <main id="main-content" tabIndex={-1}>
            <HomePage
              profile={store.profile}
              variants={store.variants}
              theme={store.theme}
              aiEnabled={aiEnabled}
              onNavigate={handleNavigate}
              onLoadSample={() => {
                store.loadSampleResume();
                announce("Loaded sample engineering resume.");
              }}
              onOpenImport={() => setImportOpen(true)}
            />
          </main>
        ) : (
          <div className={styles.workspaceShell}>
            <div className={styles.workspaceStrip}>
              <div className={styles.workspaceStripTitle}>
                <span className={styles.routeBadge}>{routeMeta.label}</span>
                <span className={styles.routeHint}>{routeMeta.hint}</span>
              </div>
              <div className={styles.workspaceStripActions}>
                <button
                  type="button"
                  className={styles.btnOnYellow}
                  onClick={() => {
                    store.loadSampleResume();
                    announce("Loaded sample engineering resume.");
                  }}
                >
                  Load Sample Resume
                </button>
                <button
                  type="button"
                  className={styles.btnOnYellow}
                  onClick={() => handleNavigate("/")}
                >
                  ← Home Overview
                </button>
              </div>
            </div>

            <div className={styles.workspace}>
              <main id="main-content" tabIndex={-1} className={styles.mainCol}>
                {route === "/editor" && (
                  <WizardForm
                    profile={store.profile}
                    activeStep={activeStep}
                    onStepChange={handleWizardStepChange}
                    onUpdateProfile={store.updateProfile}
                    styleControlsSlot={stylePanel}
                    reviewExportSlot={exportBar}
                  />
                )}

                {route === "/variants" && (
                  <VariantManager
                    profile={store.profile}
                    variants={store.variants}
                    activeVariant={store.activeVariant}
                    onSelectVariant={store.setActiveVariantId}
                    onCreateVariant={store.createVariant}
                    onUpdateActiveVariant={store.updateActiveVariant}
                    onDeleteVariant={store.deleteVariant}
                  />
                )}

                {route === "/style" && stylePanel}

                {aiOpen && (
                  <Suspense fallback={<p role="status">Loading AI Patch panel...</p>}>
                    <AiEditPanel
                      aiEnabled={aiEnabled}
                      profile={store.profile}
                      activeVariant={store.activeVariant}
                      onApplyPatchedState={(nextProfile, nextVariant) => {
                        store.replaceProfile(nextProfile);
                        if (nextVariant && store.activeVariantId === nextVariant.id) {
                          store.updateActiveVariant(() => nextVariant);
                        }
                        announce("Applied validated RFC 6902 AI patch.");
                      }}
                    />
                  </Suspense>
                )}

                {historyOpen && (
                  <Suspense fallback={<p role="status">Loading Snapshots drawer...</p>}>
                    <HistoryDrawer
                      snapshots={snapshots}
                      canUndo={store.canUndo}
                      isBusy={historyBusy}
                      onUndo={() => {
                        if (store.undo()) {
                          announce("Reverted last edit.");
                        }
                      }}
                      onSaveSnapshot={(label) => {
                        void handleSaveSnapshot(label);
                      }}
                      onRestoreSnapshot={(id) => {
                        void handleRestoreSnapshot(id);
                      }}
                    />
                  </Suspense>
                )}
              </main>

              <aside className={styles.asideCol} aria-label="Resume Previews">
                <div
                  className={styles.previewToggleRow}
                  role="tablist"
                  aria-label="Preview Mode"
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      PREVIEW_TABS,
                      previewTab,
                      setPreviewTab,
                      "preview"
                    )
                  }
                >
                  <button
                    id="preview-tab-html"
                    type="button"
                    role="tab"
                    aria-selected={previewTab === "html"}
                    aria-controls="preview-panel"
                    tabIndex={previewTab === "html" ? 0 : -1}
                    className={
                      previewTab === "html" ? styles.btnActive : styles.btn
                    }
                    onClick={() => setPreviewTab("html")}
                  >
                    HTML Preview (60 fps)
                  </button>
                  <button
                    id="preview-tab-pdf"
                    type="button"
                    role="tab"
                    aria-selected={previewTab === "pdf"}
                    aria-controls="preview-panel"
                    tabIndex={previewTab === "pdf" ? 0 : -1}
                    className={
                      previewTab === "pdf" ? styles.btnActive : styles.btn
                    }
                    onClick={() => setPreviewTab("pdf")}
                  >
                    LaTeX PDF &amp; ATS
                  </button>
                </div>

                <div
                  id="preview-panel"
                  ref={previewStageRef}
                  role="tabpanel"
                  aria-labelledby={`preview-tab-${previewTab}`}
                >
                  {previewTab === "html" ? (
                    <HtmlPreview
                      profile={store.profile}
                      variant={store.activeVariant}
                      theme={store.theme}
                    />
                  ) : (
                    <PdfPreview
                      profile={store.profile}
                      variant={store.activeVariant}
                      theme={store.theme}
                      compileResult={compileResult}
                      isCompiling={isCompiling}
                      compileError={compileError}
                      onCompileNow={() => {
                        void runCompile();
                      }}
                    />
                  )}
                </div>
              </aside>
            </div>

            <div className={styles.footerBarWrap}>{exportBar}</div>
          </div>
        )}
      </div>

      <SiteFooter
        onNavigate={handleNavigate}
        onOpenImport={() => setImportOpen(true)}
      />

      {importOpen && (
        <Suspense fallback={null}>
          <ImportModal
            isOpen={importOpen}
            onClose={() => setImportOpen(false)}
            onApplyProfile={(next) => {
              store.replaceProfile(next);
              if (route === "/") {
                handleNavigate("/editor", "basics");
              }
              announce("Applied imported resume draft.");
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
