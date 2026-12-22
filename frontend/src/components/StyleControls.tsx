import React, { useRef, useState } from "react";
import type { TargetPagesMode } from "../state/useResumeStore";
import type { PaperSize, TemplateId, ThemeConfig } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  useGSAP,
} from "../utils/motion";
import { ActionSweepBar } from "./ActionSweepBar";
import styles from "./StyleControls.module.css";

interface StyleControlsProps {
  theme: ThemeConfig;
  targetPages: TargetPagesMode;
  lowBandwidthMode: boolean;
  isCompiling: boolean;
  onChangeTheme: (next: ThemeConfig) => void;
  onChangeTargetPages: (mode: TargetPagesMode) => void;
  onToggleLowBandwidth: (enabled: boolean) => void;
  onRunAutofit: () => void;
}

const TEMPLATES: ReadonlyArray<{ id: TemplateId; label: string }> = [
  { id: "classic", label: "Universal ATS (Single Column)" },
  { id: "modern_minimal", label: "Compact Tech" },
  { id: "executive", label: "Classic Serif" },
];

const FONTS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "tex_gyre_heros", label: "TeX Gyre Heros (Sans — Helvetica metric)" },
  { id: "carlito", label: "Carlito (Sans — Calibri metric)" },
  { id: "liberation_sans", label: "Liberation Sans (Sans — Arial metric)" },
  { id: "latin_modern_sans", label: "Latin Modern Sans" },
  { id: "tex_gyre_termes", label: "TeX Gyre Termes (Serif — Times metric)" },
  { id: "tex_gyre_pagella", label: "TeX Gyre Pagella (Serif — Palatino metric)" },
  { id: "caladea", label: "Caladea (Serif — Cambria metric)" },
  { id: "latin_modern_roman", label: "Latin Modern Roman (Serif)" },
  { id: "lato", label: "Lato (Sans — Modern Humanist)" },
  { id: "roboto", label: "Roboto (Sans — Geometric Neo-Grotesque)" },
  { id: "open_sans", label: "Open Sans (Sans — Recruiter Favorite)" },
  { id: "eb_garamond", label: "EB Garamond (Serif — Editorial Classic)" },
];

const TEXT_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#111827", label: "Ink Black (17.7:1)" },
  { hex: "#0F172A", label: "Midnight Slate (18.0:1)" },
  { hex: "#1F2937", label: "Charcoal (14.7:1)" },
];

const HEADING_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#111827", label: "Ink Black (17.7:1)" },
  { hex: "#1E3A5F", label: "Deep Navy (11.4:1)" },
  { hex: "#14532D", label: "Forest Slate (9.6:1)" },
  { hex: "#374151", label: "Graphite (10.3:1)" },
  { hex: "#4C1D95", label: "Deep Indigo (10.6:1)" },
  { hex: "#7C2D12", label: "Deep Burgundy (9.2:1)" },
];

export const StyleControls: React.FC<StyleControlsProps> = ({
  theme,
  targetPages,
  lowBandwidthMode,
  isCompiling,
  onChangeTheme,
  onChangeTargetPages,
  onToggleLowBandwidth,
  onRunAutofit,
}) => {
  const containerRef = useRef<HTMLElement | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [pulseLabel, setPulseLabel] = useState("READY TO STYLE");
  const [uniformMargins, setUniformMargins] = useState(
    theme.marginTopIn === theme.marginBottomIn &&
      theme.marginTopIn === theme.marginLeftIn &&
      theme.marginTopIn === theme.marginRightIn
  );

  const applyThemeWithPulse = (next: ThemeConfig, actionLabel: string): void => {
    setPulseLabel(actionLabel);
    setPulseKey((k) => k + 1);
    onChangeTheme(next);
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-style-group]", {
          y: 12,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          stagger: STAGGER.tight,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: containerRef }
  );

  const updateMargin = (
    side: "marginTopIn" | "marginBottomIn" | "marginLeftIn" | "marginRightIn",
    value: number
  ): void => {
    if (uniformMargins) {
      applyThemeWithPulse(
        {
          ...theme,
          marginTopIn: value,
          marginBottomIn: value,
          marginLeftIn: value,
          marginRightIn: value,
        },
        `MARGINS → ${value.toFixed(2)} IN`
      );
    } else {
      applyThemeWithPulse({ ...theme, [side]: value }, `MARGIN → ${value.toFixed(2)} IN`);
    }
  };

  return (
    <section
      ref={containerRef}
      className={styles.container}
      aria-label="Typography and Layout Controls"
    >
      <ActionSweepBar
        triggerKey={pulseKey}
        loading={isCompiling}
        label={isCompiling ? "COMPILING / AUTO-FITTING..." : pulseLabel}
        tone={isCompiling ? "yellow" : "cyan"}
      />
      <div className={styles.grid2} data-style-group>
        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="template-select">
            Template Layout
          </label>
          <select
            id="template-select"
            className={styles.select}
            value={theme.templateId}
            onChange={(e) => {
              const nextId = e.target.value as TemplateId;
              const name =
                TEMPLATES.find((t) => t.id === nextId)?.label ?? nextId;
              applyThemeWithPulse(
                { ...theme, templateId: nextId },
                `TEMPLATE → ${name}`
              );
            }}
          >
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="font-select">
            Font Family (Bundled OpenType)
          </label>
          <select
            id="font-select"
            className={styles.select}
            value={theme.fontId}
            onChange={(e) => {
              const nextFont = e.target.value;
              const fontLabel =
                FONTS.find((f) => f.id === nextFont)?.label.split(" (")[0] ??
                nextFont;
              applyThemeWithPulse(
                { ...theme, fontId: nextFont },
                `FONT → ${fontLabel}`
              );
            }}
          >
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="paper-select">
            Paper Size
          </label>
          <select
            id="paper-select"
            className={styles.select}
            value={theme.paperSize}
            onChange={(e) => {
              const nextPaper = e.target.value as PaperSize;
              applyThemeWithPulse(
                { ...theme, paperSize: nextPaper },
                `PAPER → ${nextPaper.toUpperCase()}`
              );
            }}
          >
            <option value="letter">US Letter (8.5 x 11 in)</option>
            <option value="a4">A4 (210 x 297 mm)</option>
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="target-pages-select">
            Target Page Count
          </label>
          <select
            id="target-pages-select"
            className={styles.select}
            value={targetPages}
            onChange={(e) =>
              onChangeTargetPages(e.target.value as TargetPagesMode)
            }
          >
            <option value="1">1 Page (Strict Auto-Fit)</option>
            <option value="2">2 Pages (With Underfill Check)</option>
            <option value="auto">Auto (Natural Flow)</option>
          </select>
        </div>
      </div>

      <div className={styles.grid2} data-style-group>
        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="font-size-slider">
            <span>Body Font Size</span>
            <span>{theme.fontSizePt.toFixed(1)} pt</span>
          </label>
          <input
            id="font-size-slider"
            className={styles.range}
            type="range"
            min={9.2}
            max={11.5}
            step={0.1}
            value={theme.fontSizePt}
            aria-valuetext={`${theme.fontSizePt.toFixed(1)} points`}
            onChange={(e) =>
              applyThemeWithPulse(
                { ...theme, fontSizePt: Number(e.target.value) },
                `SIZE → ${Number(e.target.value).toFixed(1)} PT`
              )
            }
          />
        </div>

        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="line-height-slider">
            <span>Line Height</span>
            <span>{theme.lineHeight.toFixed(2)}</span>
          </label>
          <input
            id="line-height-slider"
            className={styles.range}
            type="range"
            min={1.05}
            max={1.35}
            step={0.01}
            value={theme.lineHeight}
            aria-valuetext={`${theme.lineHeight.toFixed(2)} line spacing`}
            onChange={(e) =>
              applyThemeWithPulse(
                { ...theme, lineHeight: Number(e.target.value) },
                `LINE HEIGHT → ${Number(e.target.value).toFixed(2)}`
              )
            }
          />
        </div>

        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="section-gap-slider">
            <span>Section Gap</span>
            <span>{theme.sectionGapPt.toFixed(1)} pt</span>
          </label>
          <input
            id="section-gap-slider"
            className={styles.range}
            type="range"
            min={4}
            max={18}
            step={0.5}
            value={theme.sectionGapPt}
            aria-valuetext={`${theme.sectionGapPt.toFixed(1)} points`}
            onChange={(e) =>
              applyThemeWithPulse(
                { ...theme, sectionGapPt: Number(e.target.value) },
                `SECTION GAP → ${Number(e.target.value).toFixed(1)} PT`
              )
            }
          />
        </div>
      </div>

      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={uniformMargins}
          onChange={(e) => {
            const next = e.target.checked;
            setUniformMargins(next);
            if (next) {
              updateMargin("marginTopIn", theme.marginTopIn);
            }
          }}
        />
        <span>Uniform Margins on All Sides</span>
      </label>

      {uniformMargins ? (
        <div className={styles.field}>
          <label className={styles.labelRow} htmlFor="margin-uniform-slider">
            <span>Page Margins (All Sides)</span>
            <span>{theme.marginTopIn.toFixed(2)} in</span>
          </label>
          <input
            id="margin-uniform-slider"
            className={styles.range}
            type="range"
            min={0.35}
            max={1.0}
            step={0.05}
            value={theme.marginTopIn}
            aria-valuetext={`${theme.marginTopIn.toFixed(2)} inches`}
            onChange={(e) => updateMargin("marginTopIn", Number(e.target.value))}
          />
        </div>
      ) : (
        <div className={styles.grid2}>
          <div className={styles.field}>
            <label className={styles.labelRow} htmlFor="margin-top-slider">
              <span>Top Margin</span>
              <span>{theme.marginTopIn.toFixed(2)} in</span>
            </label>
            <input
              id="margin-top-slider"
              className={styles.range}
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={theme.marginTopIn}
              aria-valuetext={`${theme.marginTopIn.toFixed(2)} inches`}
              onChange={(e) => updateMargin("marginTopIn", Number(e.target.value))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.labelRow} htmlFor="margin-bottom-slider">
              <span>Bottom Margin</span>
              <span>{theme.marginBottomIn.toFixed(2)} in</span>
            </label>
            <input
              id="margin-bottom-slider"
              className={styles.range}
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={theme.marginBottomIn}
              aria-valuetext={`${theme.marginBottomIn.toFixed(2)} inches`}
              onChange={(e) => updateMargin("marginBottomIn", Number(e.target.value))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.labelRow} htmlFor="margin-left-slider">
              <span>Left Margin</span>
              <span>{theme.marginLeftIn.toFixed(2)} in</span>
            </label>
            <input
              id="margin-left-slider"
              className={styles.range}
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={theme.marginLeftIn}
              aria-valuetext={`${theme.marginLeftIn.toFixed(2)} inches`}
              onChange={(e) => updateMargin("marginLeftIn", Number(e.target.value))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.labelRow} htmlFor="margin-right-slider">
              <span>Right Margin</span>
              <span>{theme.marginRightIn.toFixed(2)} in</span>
            </label>
            <input
              id="margin-right-slider"
              className={styles.range}
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={theme.marginRightIn}
              aria-valuetext={`${theme.marginRightIn.toFixed(2)} inches`}
              onChange={(e) => updateMargin("marginRightIn", Number(e.target.value))}
            />
          </div>
        </div>
      )}

      <div className={styles.field} data-style-group>
        <span className={styles.labelRow}>Body Text Color (Grayscale-Safe AAA)</span>
        <div className={styles.swatchGroup} role="radiogroup" aria-label="Body Text Color">
          {TEXT_COLORS.map((c) => {
            const active = theme.textColor.toUpperCase() === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={active}
                className={`${styles.swatchBtn} ${active ? styles.swatchBtnActive : ""}`}
                onClick={() =>
                  applyThemeWithPulse(
                    { ...theme, textColor: c.hex },
                    `BODY COLOR → ${c.hex}`
                  )
                }
              >
                <span
                  className={styles.swatchDot}
                  style={{ backgroundColor: c.hex }}
                  aria-hidden="true"
                />
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.field} data-style-group>
        <span className={styles.labelRow}>Heading Accent Color (Grayscale-Safe AAA)</span>
        <div
          className={styles.swatchGroup}
          role="radiogroup"
          aria-label="Heading Accent Color"
        >
          {HEADING_COLORS.map((c) => {
            const active = theme.headingColor.toUpperCase() === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={active}
                className={`${styles.swatchBtn} ${active ? styles.swatchBtnActive : ""}`}
                onClick={() =>
                  applyThemeWithPulse(
                    { ...theme, headingColor: c.hex },
                    `HEADING COLOR → ${c.hex}`
                  )
                }
              >
                <span
                  className={styles.swatchDot}
                  style={{ backgroundColor: c.hex }}
                  aria-hidden="true"
                />
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={theme.showLinksUnderline}
          onChange={(e) =>
            applyThemeWithPulse(
              { ...theme, showLinksUnderline: e.target.checked },
              e.target.checked ? "LINKS → UNDERLINED" : "LINKS → CLEAN"
            )
          }
        />
        <span>Underline Clickable Links in PDF</span>
      </label>

      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={lowBandwidthMode}
          onChange={(e) => onToggleLowBandwidth(e.target.checked)}
        />
        <span>Low-bandwidth / Manual compile mode (saves network &amp; CPU)</span>
      </label>

      <div className={styles.actionsRow} data-style-group>
        <button
          type="button"
          className={styles.btnPrimary}
          disabled={isCompiling || targetPages === "auto"}
          onClick={onRunAutofit}
        >
          {isCompiling ? "Running Auto-Fit..." : "Auto-Fit to Target Pages"}
        </button>
        {targetPages === "auto" && (
          <span className={styles.hint}>
            Select 1 Page or 2 Pages above to enable bounded Auto-Fit.
          </span>
        )}
      </div>
    </section>
  );
};
