import React, { useMemo, useRef, useState } from "react";
import type { MasterProfile, ResumeSection, ResumeVariant } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  useGSAP,
} from "../utils/motion";
import styles from "./VariantManager.module.css";

interface VariantManagerProps {
  profile: MasterProfile;
  variants: ResumeVariant[];
  activeVariant: ResumeVariant | null;
  onSelectVariant: (variantId: string | null) => void;
  onCreateVariant: (name: string, targetRole?: string) => void;
  onUpdateActiveVariant: (updater: (variant: ResumeVariant) => ResumeVariant) => void;
  onDeleteVariant: (variantId: string) => void;
}

function toggleInList(list: string[], id: string, hide: boolean): string[] {
  if (hide) {
    return list.includes(id) ? list : [...list, id];
  }
  return list.filter((item) => item !== id);
}

export const VariantManager: React.FC<VariantManagerProps> = ({
  profile,
  variants,
  activeVariant,
  onSelectVariant,
  onCreateVariant,
  onUpdateActiveVariant,
  onDeleteVariant,
}) => {
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("");
  const containerRef = useRef<HTMLElement | null>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        const cards = containerRef.current?.querySelectorAll("[data-variant-card]");
        if (cards && cards.length > 0) {
          gsap.from(cards, {
            y: 12,
            autoAlpha: 0,
            duration: DUR.fast,
            ease: EASE_OUT,
            stagger: STAGGER.tight,
            clearProps: "transform,opacity,visibility",
          });
        }
      });
      return () => mm.revert();
    },
    { scope: containerRef, dependencies: [activeVariant?.id] }
  );

  const orderedSections = useMemo<ResumeSection[]>(() => {
    if (!activeVariant || activeVariant.sectionOrder.length === 0) {
      return profile.sections;
    }
    const byId = new Map(profile.sections.map((s) => [s.id, s]));
    const result: ResumeSection[] = [];
    const seen = new Set<string>();
    for (const id of activeVariant.sectionOrder) {
      const sec = byId.get(id);
      if (sec && !seen.has(id)) {
        result.push(sec);
        seen.add(id);
      }
    }
    for (const sec of profile.sections) {
      if (!seen.has(sec.id)) {
        result.push(sec);
      }
    }
    return result;
  }, [profile.sections, activeVariant]);

  const moveVariantSection = (idx: number, direction: -1 | 1): void => {
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= orderedSections.length) {
      return;
    }
    const ids = orderedSections.map((s) => s.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(nextIdx, 0, moved);
    onUpdateActiveVariant((v) => ({ ...v, sectionOrder: ids }));
  };

  return (
    <section
      ref={containerRef}
      className={styles.container}
      aria-label="Resume Variant Manager"
    >
      <div className={styles.headerRow}>
        <div>
          <h2 className={styles.title}>Tailored Variants</h2>
          <p className={styles.hint}>
            Show, hide, or rename sections and bullets per role without modifying your
            Master Profile.
          </p>
        </div>
      </div>

      <div className={styles.formRow}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="variant-select">
            Active Resume View
          </label>
          <select
            id="variant-select"
            className={styles.select}
            value={activeVariant?.id ?? ""}
            onChange={(e) => onSelectVariant(e.target.value || null)}
          >
            <option value="">Master Profile (All Content)</option>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.targetRole ? ` — ${v.targetRole}` : ""}
              </option>
            ))}
          </select>
        </div>

        {activeVariant && (
          <>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="variant-rename-input">
                Rename Variant
              </label>
              <input
                id="variant-rename-input"
                className={styles.input}
                type="text"
                value={activeVariant.name}
                onChange={(e) =>
                  onUpdateActiveVariant((v) => ({ ...v, name: e.target.value }))
                }
              />
            </div>
            <button
              type="button"
              className={styles.btnDanger}
              onClick={() => onDeleteVariant(activeVariant.id)}
            >
              Delete Variant
            </button>
          </>
        )}
      </div>

      <div className={styles.formRow}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="new-variant-name">
            New Variant Name
          </label>
          <input
            id="new-variant-name"
            className={styles.input}
            type="text"
            placeholder="e.g. Backend SWE"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="new-variant-role">
            Target Role (optional)
          </label>
          <input
            id="new-variant-role"
            className={styles.input}
            type="text"
            placeholder="e.g. Platform Engineer"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={styles.btnPrimary}
          onClick={() => {
            onCreateVariant(newName || "Tailored Variant", newRole);
            setNewName("");
            setNewRole("");
          }}
        >
          Create Variant
        </button>
      </div>

      {activeVariant && (
        <div className={styles.sectionList}>
          {orderedSections.map((sec, idx) => {
            const secHidden = activeVariant.hiddenSectionIds.includes(sec.id);
            const titleOverride = activeVariant.sectionTitles[sec.id] ?? "";
            return (
              <div key={sec.id} className={styles.sectionCard} data-variant-card>
                <div className={styles.sectionTop}>
                  <label className={styles.checkLabel}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={!secHidden}
                      onChange={(e) => {
                        const visible = e.target.checked;
                        onUpdateActiveVariant((v) => ({
                          ...v,
                          hiddenSectionIds: toggleInList(
                            v.hiddenSectionIds,
                            sec.id,
                            !visible
                          ),
                        }));
                      }}
                    />
                    <strong>Include Section: {sec.title}</strong>
                  </label>

                  <div className={styles.formRow}>
                    <button
                      type="button"
                      className={styles.btn}
                      disabled={idx === 0}
                      onClick={() => moveVariantSection(idx, -1)}
                    >
                      Move Up
                    </button>
                    <button
                      type="button"
                      className={styles.btn}
                      disabled={idx === orderedSections.length - 1}
                      onClick={() => moveVariantSection(idx, 1)}
                    >
                      Move Down
                    </button>
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor={`sec-override-${sec.id}`}>
                    Variant Heading Override for {sec.title}
                  </label>
                  <input
                    id={`sec-override-${sec.id}`}
                    className={styles.input}
                    type="text"
                    placeholder={sec.title}
                    value={titleOverride}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdateActiveVariant((v) => {
                        const nextTitles = { ...v.sectionTitles };
                        if (val.trim()) {
                          nextTitles[sec.id] = val;
                        } else {
                          delete nextTitles[sec.id];
                        }
                        return { ...v, sectionTitles: nextTitles };
                      });
                    }}
                  />
                </div>

                {!secHidden && sec.entries.length > 0 && (
                  <div className={styles.nestedList}>
                    {sec.entries.map((entry) => {
                      const entryHidden = activeVariant.hiddenEntryIds.includes(
                        entry.id
                      );
                      return (
                        <div key={entry.id}>
                          <label className={styles.checkLabel}>
                            <input
                              type="checkbox"
                              className={styles.checkbox}
                              checked={!entryHidden}
                              onChange={(e) => {
                                const visible = e.target.checked;
                                onUpdateActiveVariant((v) => ({
                                  ...v,
                                  hiddenEntryIds: toggleInList(
                                    v.hiddenEntryIds,
                                    entry.id,
                                    !visible
                                  ),
                                }));
                              }}
                            />
                            <span>
                              {entry.title || "Untitled"}
                              {entry.subtitle ? ` — ${entry.subtitle}` : ""}
                            </span>
                          </label>

                          {!entryHidden && entry.bullets.length > 0 && (
                            <div className={styles.bulletList}>
                              {entry.bullets.map((bul, bIdx) => {
                                const bulHidden = activeVariant.hiddenBulletIds.includes(
                                  bul.id
                                );
                                return (
                                  <label key={bul.id} className={styles.checkLabel}>
                                    <input
                                      type="checkbox"
                                      className={styles.checkbox}
                                      checked={!bulHidden}
                                      onChange={(e) => {
                                        const visible = e.target.checked;
                                        onUpdateActiveVariant((v) => ({
                                          ...v,
                                          hiddenBulletIds: toggleInList(
                                            v.hiddenBulletIds,
                                            bul.id,
                                            !visible
                                          ),
                                        }));
                                      }}
                                    />
                                    <span>
                                      Bullet {bIdx + 1}:{" "}
                                      {bul.text.slice(0, 80) || "(empty)"}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
