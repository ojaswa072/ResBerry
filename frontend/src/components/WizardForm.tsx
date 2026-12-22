import React, { useEffect, useRef, useState } from "react";
import { createId } from "../state/useResumeStore";
import type {
  BulletItem,
  MasterProfile,
  ResumeSection,
  SectionEntry,
  SectionKind,
} from "../types/resume";
import {
  DUR,
  EASE_OUT,
  EASE_SNAP,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  safeScrollTriggerRefresh,
  useGSAP,
} from "../utils/motion";
import type { WizardStepId } from "../utils/router";
import styles from "./WizardForm.module.css";

export type { WizardStepId };

interface WizardStepDef {
  id: WizardStepId;
  label: string;
}

const WIZARD_STEPS: readonly WizardStepDef[] = [
  { id: "basics", label: "1. Basics & Links" },
  { id: "summary", label: "2. Summary" },
  { id: "education", label: "3. Education" },
  { id: "experience", label: "4. Experience" },
  { id: "projects", label: "5. Projects" },
  { id: "skills", label: "6. Skills" },
  { id: "extra", label: "7. Certifications & Custom" },
  { id: "style", label: "8. Style & Layout" },
  { id: "review", label: "9. Review & Export" },
];

interface WizardFormProps {
  profile: MasterProfile;
  activeStep?: WizardStepId;
  onStepChange?: (step: WizardStepId) => void;
  onUpdateProfile: (updater: (prev: MasterProfile) => MasterProfile) => void;
  styleControlsSlot?: React.ReactNode;
  reviewExportSlot?: React.ReactNode;
}

function reorderArray<T>(items: T[], fromIdx: number, toIdx: number): T[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= items.length ||
    toIdx >= items.length ||
    fromIdx === toIdx
  ) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

interface SkillItemsInputProps {
  id: string;
  items: string[];
  onChangeItems: (items: string[]) => void;
}

const SkillItemsInput: React.FC<SkillItemsInputProps> = ({
  id,
  items,
  onChangeItems,
}) => {
  const joined = items.join(", ");
  const [draft, setDraft] = useState(joined);

  useEffect(() => {
    const draftNormalized = draft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(", ");
    if (joined !== draftNormalized) {
      setDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);

  return (
    <input
      id={id}
      className={styles.input}
      type="text"
      value={draft}
      placeholder="e.g. Python, TypeScript, SQL"
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        onChangeItems(
          raw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        );
      }}
    />
  );
};

export const WizardForm: React.FC<WizardFormProps> = ({
  profile,
  activeStep: controlledStep,
  onStepChange,
  onUpdateProfile,
  styleControlsSlot,
  reviewExportSlot,
}) => {
  const [internalStep, setInternalStep] = useState<WizardStepId>("basics");
  const activeStep = controlledStep ?? internalStep;
  const wizardRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const prevStepIndexRef = useRef<number>(
    Math.max(0, WIZARD_STEPS.findIndex((s) => s.id === activeStep))
  );

  const setActiveStep = (nextStep: WizardStepId): void => {
    if (onStepChange) {
      onStepChange(nextStep);
    } else {
      setInternalStep(nextStep);
    }
  };

  const [draggedEntryIndex, setDraggedEntryIndex] = useState<number | null>(null);
  const [draggedBullet, setDraggedBullet] = useState<{
    entryId: string;
    index: number;
  } | null>(null);

  const stepIndex = Math.max(0, WIZARD_STEPS.findIndex((s) => s.id === activeStep));
  const progressRatio = (stepIndex + 1) / WIZARD_STEPS.length;
  const fullNameMissing = profile.fullName.trim().length === 0;

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        const reduceMotion = Boolean(context.conditions?.reduceMotion);
        if (progressBarRef.current) {
          gsap.to(progressBarRef.current, {
            scaleX: progressRatio,
            duration: reduceMotion ? 0 : DUR.base,
            ease: EASE_SNAP,
          });
        }
        if (reduceMotion) {
          prevStepIndexRef.current = stepIndex;
          return;
        }
        const direction = stepIndex >= prevStepIndexRef.current ? 1 : -1;
        prevStepIndexRef.current = stepIndex;
        if (stageRef.current) {
          gsap.from(stageRef.current, {
            x: direction * 20,
            autoAlpha: 0,
            duration: DUR.fast,
            ease: EASE_OUT,
            overwrite: true,
            clearProps: "transform,opacity,visibility",
          });
        }
        const cards = wizardRef.current?.querySelectorAll("[data-wizard-card]");
        if (cards && cards.length > 0) {
          gsap.from(cards, {
            y: 12,
            autoAlpha: 0,
            duration: DUR.micro,
            ease: EASE_OUT,
            stagger: STAGGER.tight,
            delay: 0.05,
            overwrite: true,
            clearProps: "transform,opacity,visibility",
          });
        }
      });
      safeScrollTriggerRefresh();
      return () => mm.revert();
    },
    { scope: wizardRef, dependencies: [activeStep] }
  );

  const ensureSection = (kind: SectionKind, defaultTitle: string): ResumeSection => {
    const found = profile.sections.find((s) => s.kind === kind);
    if (found) {
      return found;
    }
    const created: ResumeSection = {
      id: createId("sec"),
      kind,
      title: defaultTitle,
      entries: [],
      skillGroups: [],
    };
    onUpdateProfile((prev) => ({
      ...prev,
      sections: [...prev.sections, created],
    }));
    return created;
  };

  const updateSectionById = (
    sectionId: string,
    updater: (sec: ResumeSection) => ResumeSection
  ): void => {
    onUpdateProfile((prev) => ({
      ...prev,
      sections: prev.sections.map((sec) => (sec.id === sectionId ? updater(sec) : sec)),
    }));
  };

  const renderEntryEditor = (section: ResumeSection, kindLabel: string) => {
    const addEntry = (): void => {
      const entry: SectionEntry = {
        id: createId("ent"),
        title: "",
        subtitle: "",
        location: "",
        startDate: "",
        endDate: "",
        grade: "",
        url: "",
        tags: [],
        bullets: [
          {
            id: createId("bul"),
            text: "",
          },
        ],
      };
      updateSectionById(section.id, (sec) => ({
        ...sec,
        entries: [...sec.entries, entry],
      }));
    };

    return (
      <>
        <p id={`md-hint-${section.id}`} className={styles.hint}>
          Safe Markdown supported in bullets: <code>**bold**</code>,{" "}
          <code>*italic*</code>, and <code>[label](https://...)</code>. Optional
          fields (location, grade, end date like &ldquo;Present&rdquo; or
          &ldquo;Expected 2026&rdquo;) never block export.
        </p>

        {section.entries.map((entry, idx) => (
          <div
            key={entry.id}
            className={styles.card}
            data-wizard-card
            draggable
            onDragStart={() => setDraggedEntryIndex(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (draggedEntryIndex !== null && draggedEntryIndex !== idx) {
                updateSectionById(section.id, (sec) => ({
                  ...sec,
                  entries: reorderArray(sec.entries, draggedEntryIndex, idx),
                }));
              }
              setDraggedEntryIndex(null);
            }}
          >
            <div className={styles.cardHeader}>
              <strong>
                {kindLabel} #{idx + 1}: {entry.title || "Untitled"}
              </strong>
              <div className={styles.btnRow}>
                <button
                  type="button"
                  className={styles.btn}
                  disabled={idx === 0}
                  aria-label={`Move Up ${kindLabel} ${idx + 1}`}
                  onClick={() =>
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: reorderArray(sec.entries, idx, idx - 1),
                    }))
                  }
                >
                  Move Up
                </button>
                <button
                  type="button"
                  className={styles.btn}
                  disabled={idx === section.entries.length - 1}
                  aria-label={`Move Down ${kindLabel} ${idx + 1}`}
                  onClick={() =>
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: reorderArray(sec.entries, idx, idx + 1),
                    }))
                  }
                >
                  Move Down
                </button>
                <button
                  type="button"
                  className={styles.btnDanger}
                  aria-label={`Remove ${kindLabel} ${idx + 1}`}
                  onClick={() =>
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.filter((e) => e.id !== entry.id),
                    }))
                  }
                >
                  Remove {kindLabel}
                </button>
              </div>
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor={`title-${entry.id}`}>
                  Role / Degree / Title
                </label>
                <input
                  id={`title-${entry.id}`}
                  className={styles.input}
                  type="text"
                  value={entry.title}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, title: val } : item
                      ),
                    }));
                  }}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`subtitle-${entry.id}`}>
                  Company / School / Organization (optional)
                </label>
                <input
                  id={`subtitle-${entry.id}`}
                  className={styles.input}
                  type="text"
                  value={entry.subtitle ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, subtitle: val || null } : item
                      ),
                    }));
                  }}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`location-${entry.id}`}>
                  Location (optional)
                </label>
                <input
                  id={`location-${entry.id}`}
                  className={styles.input}
                  type="text"
                  value={entry.location ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, location: val || null } : item
                      ),
                    }));
                  }}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`grade-${entry.id}`}>
                  Grade / GPA (optional)
                </label>
                <input
                  id={`grade-${entry.id}`}
                  className={styles.input}
                  type="text"
                  placeholder="e.g. 3.9/4.0 GPA"
                  value={entry.grade ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, grade: val || null } : item
                      ),
                    }));
                  }}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`start-${entry.id}`}>
                  Start Date (optional)
                </label>
                <input
                  id={`start-${entry.id}`}
                  className={styles.input}
                  type="text"
                  placeholder="e.g. May 2022"
                  value={entry.startDate ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, startDate: val || null } : item
                      ),
                    }));
                  }}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`end-${entry.id}`}>
                  End Date (optional: Present / Expected)
                </label>
                <input
                  id={`end-${entry.id}`}
                  className={styles.input}
                  type="text"
                  placeholder="Present or Expected May 2026"
                  value={entry.endDate ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id ? { ...item, endDate: val || null } : item
                      ),
                    }));
                  }}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor={`url-${entry.id}`}>
                Project / Reference URL (optional, https://)
              </label>
              <input
                id={`url-${entry.id}`}
                className={styles.input}
                type="url"
                value={entry.url ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  updateSectionById(section.id, (sec) => ({
                    ...sec,
                    entries: sec.entries.map((item) =>
                      item.id === entry.id ? { ...item, url: val || null } : item
                    ),
                  }));
                }}
              />
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Bullets</span>
              {entry.bullets.map((bullet, bIdx) => (
                <div
                  key={bullet.id}
                  className={styles.bulletRow}
                  draggable
                  onDragStart={() =>
                    setDraggedBullet({ entryId: entry.id, index: bIdx })
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (
                      draggedBullet &&
                      draggedBullet.entryId === entry.id &&
                      draggedBullet.index !== bIdx
                    ) {
                      updateSectionById(section.id, (sec) => ({
                        ...sec,
                        entries: sec.entries.map((item) =>
                          item.id === entry.id
                            ? {
                                ...item,
                                bullets: reorderArray(
                                  item.bullets,
                                  draggedBullet.index,
                                  bIdx
                                ),
                              }
                            : item
                        ),
                      }));
                    }
                    setDraggedBullet(null);
                  }}
                >
                  <label className="sr-only" htmlFor={`bullet-${bullet.id}`}>
                    Bullet {bIdx + 1} for {entry.title || kindLabel}
                  </label>
                  <input
                    id={`bullet-${bullet.id}`}
                    aria-describedby={`md-hint-${section.id}`}
                    className={`${styles.input} ${styles.bulletInput}`}
                    type="text"
                    value={bullet.text}
                    placeholder="Action verb + measurable outcome (**bold** / *italic*)"
                    onChange={(e) => {
                      const val = e.target.value;
                      updateSectionById(section.id, (sec) => ({
                        ...sec,
                        entries: sec.entries.map((item) =>
                          item.id === entry.id
                            ? {
                                ...item,
                                bullets: item.bullets.map((b) =>
                                  b.id === bullet.id ? { ...b, text: val } : b
                                ),
                              }
                            : item
                        ),
                      }));
                    }}
                  />
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={bIdx === 0}
                    aria-label={`Move Up bullet ${bIdx + 1} in ${entry.title || kindLabel}`}
                    onClick={() =>
                      updateSectionById(section.id, (sec) => ({
                        ...sec,
                        entries: sec.entries.map((item) =>
                          item.id === entry.id
                            ? {
                                ...item,
                                bullets: reorderArray(item.bullets, bIdx, bIdx - 1),
                              }
                            : item
                        ),
                      }))
                    }
                  >
                    Move Up
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={bIdx === entry.bullets.length - 1}
                    aria-label={`Move Down bullet ${bIdx + 1} in ${entry.title || kindLabel}`}
                    onClick={() =>
                      updateSectionById(section.id, (sec) => ({
                        ...sec,
                        entries: sec.entries.map((item) =>
                          item.id === entry.id
                            ? {
                                ...item,
                                bullets: reorderArray(item.bullets, bIdx, bIdx + 1),
                              }
                            : item
                        ),
                      }))
                    }
                  >
                    Move Down
                  </button>
                  <button
                    type="button"
                    className={styles.btnDanger}
                    aria-label={`Delete Bullet ${bIdx + 1} in ${entry.title || kindLabel}`}
                    onClick={() =>
                      updateSectionById(section.id, (sec) => ({
                        ...sec,
                        entries: sec.entries.map((item) =>
                          item.id === entry.id
                            ? {
                                ...item,
                                bullets: item.bullets.filter((b) => b.id !== bullet.id),
                              }
                            : item
                        ),
                      }))
                    }
                  >
                    Delete Bullet
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => {
                    const nb: BulletItem = { id: createId("bul"), text: "" };
                    updateSectionById(section.id, (sec) => ({
                      ...sec,
                      entries: sec.entries.map((item) =>
                        item.id === entry.id
                          ? { ...item, bullets: [...item.bullets, nb] }
                          : item
                      ),
                    }));
                  }}
                >
                  Add Bullet
                </button>
              </div>
            </div>
          </div>
        ))}

        <div>
          <button type="button" className={styles.btnPrimary} onClick={addEntry}>
            Add {kindLabel}
          </button>
        </div>
      </>
    );
  };

  return (
    <div ref={wizardRef} className={styles.wizard}>
      <div className={styles.progressWrap} aria-label="Step Progress">
        <div className={styles.progressMeta}>
          <span>
            Step {stepIndex + 1} of {WIZARD_STEPS.length}
          </span>
          <span>{Math.round(progressRatio * 100)}% Complete</span>
        </div>
        <div className={styles.progressTrack} aria-hidden="true">
          <div
            ref={progressBarRef}
            className={styles.progressBar}
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>
      </div>

      <nav aria-label="Resume Builder Steps">
        <ol className={styles.stepList}>
          {WIZARD_STEPS.map((step) => {
            const isCurrent = step.id === activeStep;
            return (
              <li key={step.id}>
                <button
                  type="button"
                  className={`${styles.stepButton} ${
                    isCurrent ? styles.stepButtonActive : ""
                  }`}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => setActiveStep(step.id)}
                >
                  {step.label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section className={styles.panel} aria-label={WIZARD_STEPS[stepIndex].label}>
        <div ref={stageRef} className={styles.stepStage}>
        {activeStep === "basics" && (
          <>
            <h2 className={styles.panelTitle}>Basics &amp; Contact Links</h2>
            <div className={styles.grid2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="full-name-input">
                  Full Name (required)
                </label>
                <input
                  id="full-name-input"
                  className={styles.input}
                  type="text"
                  required
                  aria-required="true"
                  aria-invalid={fullNameMissing}
                  aria-describedby={
                    fullNameMissing ? "full-name-help full-name-error" : "full-name-help"
                  }
                  value={profile.fullName}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({ ...prev, fullName: e.target.value }))
                  }
                />
                <span id="full-name-help" className={styles.hint}>
                  Single full-name field supports mononyms, multi-part, and international names.
                </span>
                {fullNameMissing && (
                  <p id="full-name-error" className={styles.errorText}>
                    Full Name is required before compiling PDF.
                  </p>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="headline-input">
                  Headline / Target Role (optional)
                </label>
                <input
                  id="headline-input"
                  className={styles.input}
                  type="text"
                  value={profile.headline ?? ""}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      headline: e.target.value || null,
                    }))
                  }
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="email-input">
                  Email (optional)
                </label>
                <input
                  id="email-input"
                  className={styles.input}
                  type="email"
                  value={profile.email ?? ""}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      email: e.target.value || null,
                    }))
                  }
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="phone-input">
                  Phone (optional)
                </label>
                <input
                  id="phone-input"
                  className={styles.input}
                  type="tel"
                  value={profile.phone ?? ""}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      phone: e.target.value || null,
                    }))
                  }
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="location-input">
                  Location (optional)
                </label>
                <input
                  id="location-input"
                  className={styles.input}
                  type="text"
                  value={profile.location ?? ""}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      location: e.target.value || null,
                    }))
                  }
                />
              </div>
            </div>

            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <strong>Profile Links (https://, http://, mailto: only)</strong>
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      links: [
                        ...prev.links,
                        { id: createId("lnk"), label: "Website", url: "" },
                      ],
                    }))
                  }
                >
                  Add Link
                </button>
              </div>
              {profile.links.map((lnk, lIdx) => (
                <div key={lnk.id} className={styles.grid2}>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor={`lnk-label-${lnk.id}`}>
                      Link {lIdx + 1} Label
                    </label>
                    <input
                      id={`lnk-label-${lnk.id}`}
                      className={styles.input}
                      type="text"
                      value={lnk.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateProfile((prev) => ({
                          ...prev,
                          links: prev.links.map((item) =>
                            item.id === lnk.id ? { ...item, label: val } : item
                          ),
                        }));
                      }}
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor={`lnk-url-${lnk.id}`}>
                      Link {lIdx + 1} URL
                    </label>
                    <div className={styles.btnRow}>
                      <input
                        id={`lnk-url-${lnk.id}`}
                        className={styles.input}
                        type="url"
                        placeholder="https://example.com"
                        value={lnk.url}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdateProfile((prev) => ({
                            ...prev,
                            links: prev.links.map((item) =>
                              item.id === lnk.id ? { ...item, url: val } : item
                            ),
                          }));
                        }}
                      />
                      <button
                        type="button"
                        className={styles.btnDanger}
                        onClick={() =>
                          onUpdateProfile((prev) => ({
                            ...prev,
                            links: prev.links.filter((item) => item.id !== lnk.id),
                          }))
                        }
                      >
                        Remove Link
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {activeStep === "summary" && (() => {
          const sec = profile.sections.find((s) => s.kind === "summary");
          return (
            <>
              <h2 className={styles.panelTitle}>Professional Summary</h2>
              {!sec ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => ensureSection("summary", "Summary")}
                >
                  Enable Summary Section
                </button>
              ) : (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="summary-textarea">
                    Summary Text
                  </label>
                  <p id="summary-md-hint" className={styles.hint}>
                    Supports safe inline Markdown: <code>**bold**</code>,{" "}
                    <code>*italic*</code>, and <code>[label](https://...)</code>.
                  </p>
                  <textarea
                    id="summary-textarea"
                    aria-describedby="summary-md-hint"
                    className={styles.textarea}
                    value={sec.summaryText ?? ""}
                    onChange={(e) =>
                      updateSectionById(sec.id, (cur) => ({
                        ...cur,
                        summaryText: e.target.value || null,
                      }))
                    }
                  />
                </div>
              )}
            </>
          );
        })()}

        {activeStep === "education" && (() => {
          const sec = profile.sections.find((s) => s.kind === "education");
          return (
            <>
              <h2 className={styles.panelTitle}>Education</h2>
              {!sec ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => ensureSection("education", "Education")}
                >
                  Enable Education Section
                </button>
              ) : (
                renderEntryEditor(sec, "Education Entry")
              )}
            </>
          );
        })()}

        {activeStep === "experience" && (() => {
          const sec = profile.sections.find((s) => s.kind === "experience");
          return (
            <>
              <h2 className={styles.panelTitle}>Experience</h2>
              {!sec ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => ensureSection("experience", "Experience")}
                >
                  Enable Experience Section
                </button>
              ) : (
                renderEntryEditor(sec, "Experience Entry")
              )}
            </>
          );
        })()}

        {activeStep === "projects" && (() => {
          const sec = profile.sections.find((s) => s.kind === "projects");
          return (
            <>
              <h2 className={styles.panelTitle}>Projects</h2>
              {!sec ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => ensureSection("projects", "Projects")}
                >
                  Enable Projects Section
                </button>
              ) : (
                renderEntryEditor(sec, "Project")
              )}
            </>
          );
        })()}

        {activeStep === "skills" && (() => {
          const sec = profile.sections.find((s) => s.kind === "skills");
          return (
            <>
              <h2 className={styles.panelTitle}>Skills</h2>
              {!sec ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => ensureSection("skills", "Technical Skills")}
                >
                  Enable Skills Section
                </button>
              ) : (
                <>
                  {sec.skillGroups.map((grp, gIdx) => (
                    <div key={grp.id} className={styles.card}>
                      <div className={styles.cardHeader}>
                        <strong>Skill Group #{gIdx + 1}</strong>
                        <button
                          type="button"
                          className={styles.btnDanger}
                          onClick={() =>
                            updateSectionById(sec.id, (cur) => ({
                              ...cur,
                              skillGroups: cur.skillGroups.filter((g) => g.id !== grp.id),
                            }))
                          }
                        >
                          Remove Group
                        </button>
                      </div>
                      <div className={styles.grid2}>
                        <div className={styles.field}>
                          <label className={styles.label} htmlFor={`skl-cat-${grp.id}`}>
                            Category
                          </label>
                          <input
                            id={`skl-cat-${grp.id}`}
                            className={styles.input}
                            type="text"
                            value={grp.category}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSectionById(sec.id, (cur) => ({
                                ...cur,
                                skillGroups: cur.skillGroups.map((g) =>
                                  g.id === grp.id ? { ...g, category: val } : g
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label} htmlFor={`skl-items-${grp.id}`}>
                            Comma-separated Skills
                          </label>
                          <SkillItemsInput
                            id={`skl-items-${grp.id}`}
                            items={grp.items}
                            onChangeItems={(items) =>
                              updateSectionById(sec.id, (cur) => ({
                                ...cur,
                                skillGroups: cur.skillGroups.map((g) =>
                                  g.id === grp.id ? { ...g, items } : g
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  <div>
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      onClick={() =>
                        updateSectionById(sec.id, (cur) => ({
                          ...cur,
                          skillGroups: [
                            ...cur.skillGroups,
                            { id: createId("skl"), category: "Tools", items: [] },
                          ],
                        }))
                      }
                    >
                      Add Skill Group
                    </button>
                  </div>
                </>
              )}
            </>
          );
        })()}

        {activeStep === "extra" && (
          <>
            <h2 className={styles.panelTitle}>Certifications &amp; Custom Sections</h2>
            <div className={styles.btnRow}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    sections: [
                      ...prev.sections,
                      {
                        id: createId("sec"),
                        kind: "certifications",
                        title: "Certifications",
                        entries: [],
                        skillGroups: [],
                      },
                    ],
                  }))
                }
              >
                Add Certifications Section
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    sections: [
                      ...prev.sections,
                      {
                        id: createId("sec"),
                        kind: "custom",
                        title: "Custom Section",
                        entries: [],
                        skillGroups: [],
                      },
                    ],
                  }))
                }
              >
                Add Custom Section
              </button>
            </div>

            {profile.sections
              .filter((s) =>
                ["certifications", "awards", "volunteer", "publications", "custom"].includes(
                  s.kind
                )
              )
              .map((sec) => (
                <div key={sec.id} className={styles.card}>
                  <div className={styles.cardHeader}>
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor={`sec-title-${sec.id}`}>
                        Section Title
                      </label>
                      <input
                        id={`sec-title-${sec.id}`}
                        className={styles.input}
                        type="text"
                        value={sec.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateSectionById(sec.id, (cur) => ({ ...cur, title: val }));
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.btnDanger}
                      onClick={() =>
                        onUpdateProfile((prev) => ({
                          ...prev,
                          sections: prev.sections.filter((s) => s.id !== sec.id),
                        }))
                      }
                    >
                      Delete Section
                    </button>
                  </div>
                  {renderEntryEditor(sec, sec.title || "Item")}
                </div>
              ))}
          </>
        )}

        {activeStep === "style" && (
          <>
            <h2 className={styles.panelTitle}>Style &amp; Layout</h2>
            {styleControlsSlot ?? (
              <p className={styles.hint}>Style controls panel is mounted alongside this step.</p>
            )}
          </>
        )}

        {activeStep === "review" && (
          <>
            <h2 className={styles.panelTitle}>Review &amp; Export</h2>
            {reviewExportSlot ?? (
              <p className={styles.hint}>
                Compile PDF, inspect ATS audit, or export .tex source from the toolbar.
              </p>
            )}
          </>
        )}
        </div>

        <div className={styles.navFooter}>
          <button
            type="button"
            className={styles.btn}
            disabled={stepIndex <= 0}
            onClick={() => setActiveStep(WIZARD_STEPS[stepIndex - 1].id)}
          >
            Previous Step
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={stepIndex >= WIZARD_STEPS.length - 1}
            onClick={() => setActiveStep(WIZARD_STEPS[stepIndex + 1].id)}
          >
            Next Step
          </button>
        </div>
      </section>
    </div>
  );
};
