import React, { useMemo, useRef, useState } from "react";
import type { MasterProfile, ResumeSection, ResumeVariant, ThemeConfig } from "../types/resume";
import { renderMarkdownNodes, validateSafePreviewUrl } from "../utils/markdownPreview";
import {
  EASE_SNAP,
  MOTION_CONDITIONS,
  gsap,
  useGSAP,
} from "../utils/motion";
import { ActionSweepBar } from "./ActionSweepBar";
import styles from "./HtmlPreview.module.css";

interface HtmlPreviewProps {
  profile: MasterProfile;
  variant: ResumeVariant | null;
  theme: ThemeConfig;
}

function getPreviewFontStack(fontId: string): string {
  const serifIds = new Set([
    "tex_gyre_termes",
    "tex_gyre_pagella",
    "caladea",
    "latin_modern_roman",
    "eb_garamond",
  ]);
  if (serifIds.has(fontId)) {
    if (fontId === "eb_garamond") {
      return '"EB Garamond", Georgia, "Times New Roman", serif';
    }
    return 'Georgia, "Times New Roman", Times, serif';
  }
  if (fontId === "lato") {
    return 'Lato, system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  }
  if (fontId === "roboto") {
    return 'Roboto, system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  }
  if (fontId === "open_sans") {
    return '"Open Sans", system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  }
  return 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
}

function formatDates(startDate?: string | null, endDate?: string | null): string {
  const s = startDate?.trim() ?? "";
  const e = endDate?.trim() ?? "";
  if (s && e) {
    return `${s} – ${e}`;
  }
  return s || e;
}

export const HtmlPreview: React.FC<HtmlPreviewProps> = ({
  profile,
  variant,
  theme,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLElement | null>(null);
  const [liveSyncKey, setLiveSyncKey] = useState(0);
  const [syncLabel, setSyncLabel] = useState("LIVE PREVIEW READY");
  const isFirstProfileRun = useRef(true);
  const isFirstThemeRun = useRef(true);

  const themeKey = useMemo(() => JSON.stringify(theme), [theme]);

  // Crisp millisecond sweep when typing/editing resume content (zero text flicker)
  useGSAP(
    () => {
      if (isFirstProfileRun.current) {
        isFirstProfileRun.current = false;
        return;
      }
      setSyncLabel("LIVE SYNC • CONTENT UPDATED");
      setLiveSyncKey((k) => k + 1);
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion || !pageRef.current) {
          return;
        }
        gsap.fromTo(
          pageRef.current,
          { y: 2 },
          {
            y: 0,
            duration: 0.16,
            ease: EASE_SNAP,
            overwrite: true,
            clearProps: "transform",
          }
        );
      });
      return () => mm.revert();
    },
    { scope: wrapRef, dependencies: [profile.updatedAt, variant?.updatedAt] }
  );

  // Tactile millisecond settle when changing font, color, template, or margins
  useGSAP(
    () => {
      if (isFirstThemeRun.current) {
        isFirstThemeRun.current = false;
        return;
      }
      setSyncLabel("STYLE APPLIED");
      setLiveSyncKey((k) => k + 1);
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion || !pageRef.current) {
          return;
        }
        gsap.fromTo(
          pageRef.current,
          { scale: 0.99 },
          {
            scale: 1,
            duration: 0.24,
            ease: EASE_SNAP,
            overwrite: true,
            clearProps: "transform",
          }
        );
      });
      return () => mm.revert();
    },
    { scope: wrapRef, dependencies: [themeKey] }
  );

  const visibleSections = useMemo<ResumeSection[]>(() => {
    const hiddenSecs = new Set(variant?.hiddenSectionIds ?? []);
    const byId = new Map(
      profile.sections.filter((s) => !hiddenSecs.has(s.id)).map((s) => [s.id, s])
    );
    const ordered: ResumeSection[] = [];
    const seen = new Set<string>();

    if (variant?.sectionOrder.length) {
      for (const id of variant.sectionOrder) {
        const sec = byId.get(id);
        if (sec && !seen.has(id)) {
          ordered.push(sec);
          seen.add(id);
        }
      }
    }
    for (const sec of profile.sections) {
      if (byId.has(sec.id) && !seen.has(sec.id)) {
        ordered.push(sec);
      }
    }
    return ordered;
  }, [profile.sections, variant]);

  const hiddenEntries = useMemo(
    () => new Set(variant?.hiddenEntryIds ?? []),
    [variant]
  );
  const hiddenBullets = useMemo(
    () => new Set(variant?.hiddenBulletIds ?? []),
    [variant]
  );

  const isCompact = theme.templateId === "modern_minimal";
  const isClassicSerif = theme.templateId === "executive";
  const linkClass = theme.showLinksUnderline ? styles.linkUnderlined : styles.linkPlain;
  const widthIn = theme.paperSize === "a4" ? "8.27in" : "8.5in";
  const minHeightIn = theme.paperSize === "a4" ? "11.69in" : "11in";

  const pageStyle = {
    width: "100%",
    maxWidth: widthIn,
    minHeight: minHeightIn,
    paddingTop: `${theme.marginTopIn}in`,
    paddingBottom: `${theme.marginBottomIn}in`,
    paddingLeft: `${theme.marginLeftIn}in`,
    paddingRight: `${theme.marginRightIn}in`,
    fontFamily: getPreviewFontStack(theme.fontId),
    fontSize: `${theme.fontSizePt}pt`,
    lineHeight: theme.lineHeight,
    color: theme.textColor,
    "--section-gap": `${theme.sectionGapPt}pt`,
  } as React.CSSProperties;

  const contactItems: React.ReactNode[] = [];
  if (profile.location?.trim()) {
    contactItems.push(profile.location.trim());
  }
  if (profile.phone?.trim()) {
    contactItems.push(profile.phone.trim());
  }
  if (profile.email?.trim()) {
    const email = profile.email.trim();
    contactItems.push(
      <a key="email" href={`mailto:${email}`} className={linkClass}>
        {email}
      </a>
    );
  }
  for (const lnk of profile.links) {
    const safe = validateSafePreviewUrl(lnk.url);
    if (safe) {
      contactItems.push(
        <a
          key={lnk.id}
          href={safe}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          {lnk.label}
        </a>
      );
    }
  }

  return (
    <div
      ref={wrapRef}
      className={styles.wrapper}
      role="region"
      aria-label="Instant HTML Resume Preview"
    >
      <div style={{ marginBottom: "8px" }}>
        <ActionSweepBar
          triggerKey={liveSyncKey}
          label={syncLabel}
          tone={syncLabel === "STYLE APPLIED" ? "yellow" : "cyan"}
          tight
        />
      </div>
      <article ref={pageRef} className={styles.page} style={pageStyle}>
        <header className={isCompact ? styles.headerLeft : styles.headerCentered}>
          <h1
            className={styles.name}
            style={{
              color: theme.headingColor,
              fontSize: isClassicSerif ? "1.9em" : "1.65em",
            }}
          >
            {profile.fullName || "Unnamed Candidate"}
          </h1>
          {profile.headline && (
            <p
              className={styles.headline}
              style={{ fontStyle: isClassicSerif ? "italic" : "normal" }}
            >
              {profile.headline}
            </p>
          )}
          {contactItems.length > 0 && (
            <p className={styles.contactLine}>
              {contactItems.map((item, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 ? (isClassicSerif ? " • " : " | ") : null}
                  {item}
                </React.Fragment>
              ))}
            </p>
          )}
        </header>

        {visibleSections.map((sec) => {
          const title = variant?.sectionTitles[sec.id] ?? sec.title;
          const visibleEntries = sec.entries.filter((e) => !hiddenEntries.has(e.id));
          if (
            sec.kind === "summary" &&
            !sec.summaryText?.trim()
          ) {
            return null;
          }
          if (
            sec.kind === "skills" &&
            sec.skillGroups.every((g) => g.items.length === 0)
          ) {
            return null;
          }
          if (
            sec.kind !== "summary" &&
            sec.kind !== "skills" &&
            visibleEntries.length === 0 &&
            !sec.summaryText?.trim()
          ) {
            return null;
          }

          return (
            <section key={sec.id}>
              <h2
                className={`${styles.sectionHeading} ${
                  !isCompact && !isClassicSerif ? styles.sectionHeadingUppercase : ""
                }`}
                style={{ color: theme.headingColor }}
              >
                {title}
              </h2>

              {sec.summaryText && (
                <p className={styles.summaryPara}>{renderMarkdownNodes(sec.summaryText)}</p>
              )}

              {sec.kind === "skills" &&
                sec.skillGroups.map((grp) =>
                  grp.items.length > 0 ? (
                    <p key={grp.id} className={styles.skillLine}>
                      <strong>{grp.category}:</strong> {grp.items.join(", ")}
                    </p>
                  ) : null
                )}

              {visibleEntries.map((entry) => {
                const entryBullets = entry.bullets.filter(
                  (b) => !hiddenBullets.has(b.id) && b.text.trim()
                );
                const dates = formatDates(entry.startDate, entry.endDate);
                const safeEntryUrl = entry.url
                  ? validateSafePreviewUrl(entry.url)
                  : null;

                return (
                  <div key={entry.id} className={styles.entryBlock}>
                    <div className={styles.entryRow}>
                      <div>
                        <strong>
                          {safeEntryUrl ? (
                            <a
                              href={safeEntryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={linkClass}
                            >
                              {entry.title}
                            </a>
                          ) : (
                            entry.title
                          )}
                        </strong>
                        {isCompact && entry.subtitle ? (
                          <>
                            {" — "}
                            <span className={styles.entryMeta}>{entry.subtitle}</span>
                          </>
                        ) : null}
                        {isCompact && entry.grade ? ` (${entry.grade})` : null}
                      </div>
                      <span>
                        {isCompact && entry.location
                          ? `${entry.location}${dates ? " | " : ""}`
                          : null}
                        {dates}
                      </span>
                    </div>

                    {!isCompact && (entry.subtitle || entry.location || entry.grade) && (
                      <div className={styles.entryRow}>
                        <span className={styles.entryMeta}>
                          {entry.subtitle}
                          {entry.subtitle && entry.grade ? " — " : ""}
                          {entry.grade}
                        </span>
                        <span>{entry.location}</span>
                      </div>
                    )}

                    {entry.tags.length > 0 && (
                      <div style={{ fontSize: "0.9em" }}>
                        <strong>Keywords:</strong> {entry.tags.join(", ")}
                      </div>
                    )}

                    {entryBullets.length > 0 && (
                      <ul className={styles.bulletList}>
                        {entryBullets.map((bul) => (
                          <li key={bul.id} className={styles.bulletItem}>
                            {renderMarkdownNodes(bul.text)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
      </article>
    </div>
  );
};
