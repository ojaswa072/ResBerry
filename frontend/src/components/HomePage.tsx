import React, { useMemo, useRef, useState } from "react";
import type { MasterProfile, ResumeVariant, ThemeConfig } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  EASE_SNAP,
  MOTION_CONDITIONS,
  STAGGER,
  ScrollTrigger,
  gsap,
  safeScrollTriggerRefresh,
  useGSAP,
} from "../utils/motion";
import { buildHref, type AppRoute, type WizardStepId } from "../utils/router";
import styles from "./HomePage.module.css";

interface HomePageProps {
  profile: MasterProfile;
  variants: ResumeVariant[];
  theme: ThemeConfig;
  aiEnabled: boolean;
  onNavigate: (route: AppRoute, step?: WizardStepId | null) => void;
  onLoadSample: () => void;
  onOpenImport: () => void;
}

type StepCategory = "all" | "content" | "design" | "export";

interface WorkflowCardDef {
  id: string;
  num: string;
  title: string;
  category: Exclude<StepCategory, "all">;
  badge: string;
  description: string;
  route: AppRoute;
  step?: WizardStepId;
  toneClass: string;
}

const WORKFLOW_CARDS: readonly WorkflowCardDef[] = [
  {
    id: "step-basics",
    num: "01",
    title: "Basics & Links",
    category: "content",
    badge: "CONTENT",
    description:
      "Single full-name field supporting mononyms, headline, email, phone, location, and validated https/mailto links.",
    route: "/editor",
    step: "basics",
    toneClass: styles.toneCyan,
  },
  {
    id: "step-summary",
    num: "02",
    title: "Summary",
    category: "content",
    badge: "CONTENT",
    description:
      "Focused executive summary with safe inline Markdown (**bold**, *italic*, and clickable links).",
    route: "/editor",
    step: "summary",
    toneClass: styles.toneWhite,
  },
  {
    id: "step-education",
    num: "03",
    title: "Education",
    category: "content",
    badge: "CONTENT",
    description:
      "Degrees, schools, optional GPA/grade, expected graduation dates, and keyboard-reorderable bullet lists.",
    route: "/editor",
    step: "education",
    toneClass: styles.toneBlush,
  },
  {
    id: "step-experience",
    num: "04",
    title: "Experience",
    category: "content",
    badge: "CONTENT",
    description:
      "Role history with keyboard Move Up / Down controls, drag-and-drop, and zero fighting with misaligned tabs.",
    route: "/editor",
    step: "experience",
    toneClass: styles.toneYellow,
  },
  {
    id: "step-projects",
    num: "05",
    title: "Projects",
    category: "content",
    badge: "CONTENT",
    description:
      "Technical projects with validated reference URLs, stack keywords, and quantified bullet items.",
    route: "/editor",
    step: "projects",
    toneClass: styles.toneWhite,
  },
  {
    id: "step-skills",
    num: "06",
    title: "Skills",
    category: "content",
    badge: "CONTENT",
    description:
      "Categorized comma-separated skill groups optimized for single-column ATS keyword indexing.",
    route: "/editor",
    step: "skills",
    toneClass: styles.toneMuted,
  },
  {
    id: "step-extra",
    num: "07",
    title: "Certifications & Custom",
    category: "content",
    badge: "CONTENT",
    description:
      "Add certifications, awards, publications, volunteering, or fully custom titled sections.",
    route: "/editor",
    step: "extra",
    toneClass: styles.toneBlush,
  },
  {
    id: "step-style",
    num: "08",
    title: "Style & Layout",
    category: "design",
    badge: "DESIGN",
    description:
      "Pick among 3 ATS templates, 12 bundled OpenType/TrueType fonts, Letter/A4 paper, AAA colors, and margins.",
    route: "/editor",
    step: "style",
    toneClass: styles.toneGreen,
  },
  {
    id: "step-review",
    num: "09",
    title: "Review & Export",
    category: "export",
    badge: "EXPORT",
    description:
      "Download compiled PDF, Overleaf-ready .tex source, JSON backups, or permanently Delete My Data.",
    route: "/editor",
    step: "review",
    toneClass: styles.toneCoral,
  },
  {
    id: "mode-variants",
    num: "10",
    title: "Tailored Variants",
    category: "design",
    badge: "MODE",
    description:
      "Show, hide, rename, or reorder sections and bullets per role — retire your folder of seventeen Final_v2_REAL.pdf files.",
    route: "/variants",
    toneClass: styles.toneBlue,
  },
  {
    id: "mode-autofit",
    num: "11",
    title: "Bounded Auto-Fit",
    category: "design",
    badge: "ENGINE",
    description:
      "Up to 10 deterministic tightening steps (gap → line height → margins → font size) with 9.2pt floor.",
    route: "/style",
    toneClass: styles.toneYellow,
  },
  {
    id: "mode-ats",
    num: "12",
    title: "ATS Text Audit",
    category: "export",
    badge: "AUDIT",
    description:
      "Run offline pdftotext checks on the real PDF to prove bots can actually read your name, links, and keywords.",
    route: "/editor",
    step: "review",
    toneClass: styles.toneCyan,
  },
];

const TEMPLATE_LABELS: Record<ThemeConfig["templateId"], string> = {
  classic: "Universal ATS",
  modern_minimal: "Compact Tech",
  executive: "Classic Serif",
};

const PipelineIllustration: React.FC = () => (
  <svg
    className={styles.heroSvg}
    viewBox="0 0 540 420"
    fill="none"
    role="img"
    aria-label="Flat editorial diagram showing a structured single-column resume sheet transformed by the offline Tectonic LaTeX engine into a verified readable PDF stream."
  >
    {/* Background civic grid */}
    <g data-svg-layer="grid" stroke="#000000" strokeWidth="1.5" opacity="0.22">
      <line x1="0" y1="60" x2="540" y2="60" />
      <line x1="0" y1="120" x2="540" y2="120" />
      <line x1="0" y1="180" x2="540" y2="180" />
      <line x1="0" y1="240" x2="540" y2="240" />
      <line x1="0" y1="300" x2="540" y2="300" />
      <line x1="0" y1="360" x2="540" y2="360" />
      <line x1="90" y1="0" x2="90" y2="420" />
      <line x1="180" y1="0" x2="180" y2="420" />
      <line x1="270" y1="0" x2="270" y2="420" />
      <line x1="360" y1="0" x2="360" y2="420" />
      <line x1="450" y1="0" x2="450" y2="420" />
    </g>

    {/* Offset solid accent block */}
    <rect
      data-svg-layer="accent"
      x="56"
      y="56"
      width="224"
      height="304"
      fill="#FFD400"
      stroke="#000000"
      strokeWidth="3"
    />

    {/* Single-column Resume Sheet */}
    <g data-svg-layer="sheet">
      <rect
        x="38"
        y="38"
        width="224"
        height="304"
        fill="#FFFFFF"
        stroke="#000000"
        strokeWidth="3"
      />
      <rect x="38" y="38" width="224" height="52" fill="#00B5EE" stroke="#000000" strokeWidth="3" />
      <rect x="54" y="54" width="122" height="12" fill="#000000" />
      <rect x="54" y="72" width="160" height="6" fill="#000000" />

      {/* Section 1 */}
      <rect x="54" y="108" width="84" height="8" fill="#0070C9" />
      <line x1="54" y1="122" x2="244" y2="122" stroke="#000000" strokeWidth="2.5" />
      <rect data-svg-bar x="54" y="132" width="188" height="7" fill="#000000" />
      <rect data-svg-bar x="54" y="145" width="166" height="7" fill="#000000" />
      <rect data-svg-bar x="54" y="158" width="144" height="7" fill="#D8DCE0" />

      {/* Section 2 */}
      <rect x="54" y="186" width="96" height="8" fill="#FF5A36" />
      <line x1="54" y1="200" x2="244" y2="200" stroke="#000000" strokeWidth="2.5" />
      <rect data-svg-bar x="54" y="210" width="176" height="7" fill="#000000" />
      <rect data-svg-bar x="54" y="223" width="152" height="7" fill="#000000" />
      <rect data-svg-bar x="54" y="236" width="184" height="7" fill="#D8DCE0" />

      {/* Section 3 */}
      <rect x="54" y="264" width="76" height="8" fill="#4CD964" stroke="#000000" strokeWidth="1" />
      <line x1="54" y1="278" x2="244" y2="278" stroke="#000000" strokeWidth="2.5" />
      <rect data-svg-bar x="54" y="288" width="58" height="16" fill="#FFD400" stroke="#000000" strokeWidth="2" />
      <rect data-svg-bar x="120" y="288" width="58" height="16" fill="#00B5EE" stroke="#000000" strokeWidth="2" />
      <rect data-svg-bar x="186" y="288" width="58" height="16" fill="#FFFFFF" stroke="#000000" strokeWidth="2" />
    </g>

    {/* Connecting Flow Arrow */}
    <g data-svg-layer="flow">
      <line x1="280" y1="142" x2="328" y2="142" stroke="#000000" strokeWidth="4" />
      <polygon points="326,130 348,142 326,154" fill="#000000" />
      <line x1="280" y1="268" x2="328" y2="268" stroke="#000000" strokeWidth="4" />
      <polygon points="326,256 348,268 326,280" fill="#000000" />
    </g>

    {/* Top Right: Isolated Tectonic Module */}
    <g data-svg-layer="module-top">
      <rect x="352" y="74" width="150" height="114" fill="#0070C9" stroke="#000000" strokeWidth="3" />
      <rect x="352" y="74" width="150" height="28" fill="#000000" />
      <text
        x="366"
        y="93"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="900"
        letterSpacing="1.2"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        TECTONIC 0.17
      </text>
      <text
        x="366"
        y="132"
        fill="#FFFFFF"
        fontSize="26"
        fontWeight="900"
        fontFamily="monospace"
      >
        \TeX{}
      </text>
      <rect x="366" y="148" width="122" height="22" fill="#FFFFFF" stroke="#000000" strokeWidth="2" />
      <text
        x="375"
        y="163"
        fill="#000000"
        fontSize="10"
        fontWeight="800"
        letterSpacing="0.8"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        --ONLY-CACHED
      </text>
    </g>

    {/* Bottom Right: Verified ATS Extract Card */}
    <g data-svg-layer="module-bottom">
      <rect x="352" y="216" width="150" height="126" fill="#4CD964" stroke="#000000" strokeWidth="3" />
      <rect x="352" y="216" width="150" height="28" fill="#000000" />
      <text
        x="366"
        y="235"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="900"
        letterSpacing="1.2"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        ATS VERIFIED
      </text>
      <polyline
        points="368,284 388,304 426,262"
        fill="none"
        stroke="#000000"
        strokeWidth="6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <rect x="442" y="264" width="44" height="8" fill="#000000" />
      <rect x="442" y="280" width="32" height="8" fill="#000000" />
      <rect x="442" y="296" width="40" height="8" fill="#000000" />
      <rect x="358" y="314" width="138" height="14" fill="#FFFFFF" stroke="#000000" strokeWidth="2" />
      <text
        x="365"
        y="324.5"
        fill="#000000"
        fontSize="8.5"
        fontWeight="800"
        letterSpacing="0.5"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        NO LIGATURES • UTF-8
      </text>
    </g>

    {/* Top left decorative geometric stamp */}
    <g data-svg-layer="stamp">
      <rect x="292" y="38" width="44" height="22" fill="#FF5A36" stroke="#000000" strokeWidth="3" />
      <circle cx="486" cy="46" r="14" fill="#00B5EE" stroke="#000000" strokeWidth="3" />
      <rect x="38" y="366" width="124" height="22" fill="#000000" />
      <text
        x="48"
        y="381"
        fill="#FFFFFF"
        fontSize="10"
        fontWeight="900"
        letterSpacing="1"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        SHA-256 CACHED
      </text>
      <rect x="172" y="366" width="108" height="22" fill="#FFFFFF" stroke="#000000" strokeWidth="2.5" />
      <text
        x="182"
        y="381"
        fill="#000000"
        fontSize="10"
        fontWeight="900"
        letterSpacing="1"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        WCAG 2.2 AA
      </text>
      <rect x="352" y="366" width="150" height="22" fill="#FFD400" stroke="#000000" strokeWidth="2.5" />
      <text
        x="362"
        y="381"
        fill="#000000"
        fontSize="10"
        fontWeight="900"
        letterSpacing="1"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        LOCAL-FIRST DATA
      </text>
    </g>
  </svg>
);

export const HomePage: React.FC<HomePageProps> = ({
  profile,
  variants,
  theme,
  aiEnabled,
  onNavigate,
  onLoadSample,
  onOpenImport,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<StepCategory>("all");

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WORKFLOW_CARDS.filter((card) => {
      if (category !== "all" && card.category !== category) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        card.title.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q) ||
        card.badge.toLowerCase().includes(q) ||
        card.num.includes(q)
      );
    });
  }, [category, query]);

  // Initial Hero timeline + ScrollTrigger sections
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }

        const heroTl = gsap.timeline({
          defaults: { ease: EASE_SNAP, duration: DUR.hero },
        });
        heroTl
          .from("[data-hero-kicker]", {
            y: -12,
            autoAlpha: 0,
            duration: DUR.fast,
            clearProps: "transform,opacity,visibility",
          })
          .from(
            "[data-hero-title]",
            {
              y: 26,
              autoAlpha: 0,
              clipPath: "inset(0 0 100% 0)",
              clearProps: "transform,opacity,visibility,clipPath",
            },
            "-=0.16"
          )
          .from(
            "[data-hero-copy]",
            {
              y: 16,
              autoAlpha: 0,
              duration: DUR.base,
              ease: EASE_OUT,
              clearProps: "transform,opacity,visibility",
            },
            "-=0.35"
          )
          .from(
            "[data-hero-cta]",
            {
              y: 14,
              autoAlpha: 0,
              duration: DUR.fast,
              ease: EASE_OUT,
              stagger: 0.06,
              clearProps: "transform,opacity,visibility",
            },
            "-=0.25"
          )
          .from(
            '[data-svg-layer="accent"], [data-svg-layer="sheet"]',
            {
              x: -24,
              autoAlpha: 0,
              duration: DUR.base,
              ease: EASE_OUT,
              stagger: 0.07,
              clearProps: "transform,opacity,visibility",
            },
            0.12
          )
          .from(
            "[data-svg-bar]",
            {
              scaleX: 0,
              transformOrigin: "left center",
              duration: DUR.fast,
              ease: EASE_OUT,
              stagger: 0.035,
              clearProps: "transform",
            },
            0.35
          )
          .from(
            '[data-svg-layer="flow"], [data-svg-layer="module-top"], [data-svg-layer="module-bottom"], [data-svg-layer="stamp"]',
            {
              y: 18,
              autoAlpha: 0,
              duration: DUR.fast,
              ease: EASE_OUT,
              stagger: 0.065,
              clearProps: "transform,opacity,visibility",
            },
            0.28
          );

        gsap.from("[data-scroll-filter]", {
          y: 14,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          clearProps: "transform,opacity,visibility",
          scrollTrigger: {
            trigger: "[data-scroll-filter]",
            start: "top 92%",
            once: true,
          },
        });

        ScrollTrigger.batch("[data-workflow-card]", {
          start: "top 92%",
          once: true,
          interval: 0.08,
          onEnter: (batch) => {
            gsap.from(batch, {
              y: 22,
              autoAlpha: 0,
              duration: DUR.fast,
              ease: EASE_OUT,
              stagger: STAGGER.grid,
              overwrite: true,
              clearProps: "transform,opacity,visibility",
            });
          },
        });

        const highlightsTl = gsap.timeline({
          scrollTrigger: {
            trigger: "[data-highlights-band]",
            start: "top 90%",
            once: true,
          },
        });
        highlightsTl
          .from("[data-highlights-rule]", {
            scaleX: 0,
            duration: DUR.base,
            ease: EASE_SNAP,
            clearProps: "transform",
          })
          .from(
            "[data-stat-cell]",
            {
              y: 18,
              autoAlpha: 0,
              duration: DUR.fast,
              ease: EASE_OUT,
              stagger: STAGGER.base,
              clearProps: "transform,opacity,visibility",
            },
            "-=0.2"
          );
      });
      return () => mm.revert();
    },
    { scope: rootRef }
  );

  // Re-stagger filtered cards smoothly when filter/query changes
  const isFirstFilterRun = useRef(true);
  useGSAP(
    () => {
      if (isFirstFilterRun.current) {
        isFirstFilterRun.current = false;
        return;
      }
      safeScrollTriggerRefresh();
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-workflow-card]", {
          y: 14,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          stagger: 0.03,
          overwrite: true,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: rootRef, dependencies: [category, query] }
  );

  const handleCardClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    card: WorkflowCardDef
  ): void => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(card.route, card.step);
  };

  return (
    <div ref={rootRef} className={styles.home}>
      {/* 1. 50/50 Split Civic-Grid Hero */}
      <section className={styles.hero} aria-label="ResBerry Overview">
        <div className={styles.heroCyan}>
          <p className={styles.kicker} data-hero-kicker>
            Offline Tectonic 0.17.0 • Zero Tracking • WCAG 2.2
          </p>
          <h1 className={styles.heroTitle} data-hero-title>
            ATS-Safe LaTeX Resumes, Built Clean.
          </h1>
          <p className={styles.heroCopy} data-hero-copy>
            Write once in a 9-step workspace, spin up role-specific variants, let
            bounded Auto-Fit negotiate peacefully with page two, and compile crisp,
            ligature-free PDFs without keeping twelve Overleaf tabs open.
          </p>
          <div className={styles.heroActions}>
            <a
              href={buildHref("/editor", "basics")}
              className={styles.btnSolidBlack}
              data-hero-cta
              onClick={(e) => {
                if (
                  e.metaKey ||
                  e.ctrlKey ||
                  e.shiftKey ||
                  e.altKey ||
                  e.button !== 0
                ) {
                  return;
                }
                e.preventDefault();
                onNavigate("/editor", "basics");
              }}
            >
              Open Editor →
            </a>
            <button
              type="button"
              className={styles.btnOutlineBlack}
              data-hero-cta
              onClick={() => {
                onLoadSample();
                onNavigate("/editor", "basics");
              }}
            >
              Try Sample Resume
            </button>
            <button
              type="button"
              className={styles.btnOutlineBlack}
              data-hero-cta
              onClick={onOpenImport}
            >
              Import PDF / .tex
            </button>
          </div>
        </div>

        <div className={styles.heroBlush}>
          <PipelineIllustration />
        </div>
      </section>

      {/* 2. Bordered Quick-Action / Filter Bar */}
      <section
        className={styles.filterBar}
        aria-label="Filter Workflow Steps"
        data-scroll-filter
      >
        <div className={styles.searchCell}>
          <label className={styles.filterLabel} htmlFor="home-step-filter">
            Find Step
          </label>
          <input
            id="home-step-filter"
            className={styles.searchInput}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by step, e.g. skills, autofit, pdf, ats..."
          />
        </div>

        <div
          className={styles.filterChips}
          role="group"
          aria-label="Filter by workflow category"
        >
          {(
            [
              ["all", "All"],
              ["content", "Content"],
              ["design", "Design"],
              ["export", "Export"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${styles.chipBtn} ${
                category === id ? styles.chipBtnActive : ""
              }`}
              aria-pressed={category === id}
              onClick={() => setCategory(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.metaCell}>
          <span aria-live="polite">
            {filteredCards.length} / {WORKFLOW_CARDS.length} shown
          </span>
          {(query || category !== "all") && (
            <button
              type="button"
              className={styles.resetLink}
              onClick={() => {
                setQuery("");
                setCategory("all");
              }}
            >
              Reset
            </button>
          )}
        </div>

        <a
          href={buildHref("/editor", "basics")}
          className={styles.jumpBtn}
          onClick={(e) => {
            if (
              e.metaKey ||
              e.ctrlKey ||
              e.shiftKey ||
              e.altKey ||
              e.button !== 0
            ) {
              return;
            }
            e.preventDefault();
            onNavigate("/editor", "basics");
          }}
        >
          Start Step 01 →
        </a>
      </section>

      {/* 3. Every-Step Color-Blocked Workflow Grid */}
      <section aria-labelledby="workflow-grid-heading">
        <div className={styles.sectionHead}>
          <h2 id="workflow-grid-heading" className={styles.sectionTitle}>
            Every Step in the Pipeline
          </h2>
          <p className={styles.sectionSub}>
            Jump straight into any of the 9 wizard steps, tailored role variants,
            deterministic Auto-Fit engine, or offline ATS text verification.
          </p>
        </div>

        <div className={styles.workflowGrid}>
          {filteredCards.length === 0 ? (
            <div className={styles.emptyCell}>
              <p>No workflow steps match &ldquo;{query}&rdquo;.</p>
              <button
                type="button"
                className={styles.btnOutlineBlack}
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                }}
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filteredCards.map((card) => (
              <a
                key={card.id}
                href={buildHref(card.route, card.step)}
                className={`${styles.card} ${card.toneClass}`}
                data-workflow-card
                onClick={(e) => handleCardClick(e, card)}
              >
                <div>
                  <div className={styles.cardTop}>
                    <span className={styles.cardNum}>{card.num}</span>
                    <span className={styles.cardBadge}>{card.badge}</span>
                  </div>
                  <h3 className={styles.cardTitle}>{card.title}</h3>
                  <p className={styles.cardDesc}>{card.description}</p>
                </div>
                <span className={styles.cardFooter}>Jump to step →</span>
              </a>
            ))
          )}
        </div>
      </section>

      {/* 4. Real Verified Architecture & Live Draft Highlights */}
      <section aria-labelledby="highlights-heading" data-highlights-band>
        <div className={styles.highlightsRule} data-highlights-rule />
        <div className={styles.sectionHead}>
          <h2 id="highlights-heading" className={styles.sectionTitle}>
            Engine Specs &amp; Your Current Draft
          </h2>
          <p className={styles.sectionSub}>
            Every value below reflects actual repository capabilities or your browser’s
            live localStorage draft.
          </p>
        </div>

        <div className={styles.highlightsGrid}>
          <div className={styles.statCell} data-stat-cell>
            <span className={styles.statValue}>3</span>
            <span className={styles.statLabel}>ATS-Safe Templates</span>
            <p className={styles.statDetail}>
              Universal ATS, Compact Tech, and Classic Serif — single column, zero
              layout tables.
            </p>
          </div>
          <div className={styles.statCell} data-stat-cell>
            <span className={styles.statValue}>12</span>
            <span className={styles.statLabel}>Bundled Resume Fonts</span>
            <p className={styles.statDetail}>
              Includes Lato, Roboto, Open Sans, EB Garamond, TeX Gyre, Carlito, and
              Caladea — Ligatures=NoCommon keeps keywords searchable.
            </p>
          </div>
          <div className={styles.statCell} data-stat-cell>
            <span className={styles.statValue}>10</span>
            <span className={styles.statLabel}>Max Auto-Fit Passes</span>
            <p className={styles.statDetail}>
              Deterministic step-down order with hard 9.2pt font and 0.35 in margin
              floors. No microscopic 6pt ransom notes.
            </p>
          </div>
          <div className={styles.statCell} data-stat-cell>
            <span className={styles.statValue}>0</span>
            <span className={styles.statLabel}>Trackers or Outbound Worker Net</span>
            <p className={styles.statDetail}>
              Sandboxed non-root compiler with zero internet access — your job hunt
              stays strictly between you and your terminal.
            </p>
          </div>
        </div>

        <div className={styles.liveStrip}>
          <div className={styles.liveInfo}>
            <span className={styles.filterLabel}>Active Local Draft</span>
            <div className={styles.liveTags}>
              <span className={styles.liveTag}>
                Candidate: {profile.fullName || "Unnamed"}
              </span>
              <span className={styles.liveTag}>
                Sections: {profile.sections.length}
              </span>
              <span className={styles.liveTag}>Variants: {variants.length}</span>
              <span className={styles.liveTag}>
                Template: {TEMPLATE_LABELS[theme.templateId]}
              </span>
              <span className={styles.liveTag}>
                AI Adapter: {aiEnabled ? "Configured (Opt-in)" : "Disabled (Offline)"}
              </span>
            </div>
          </div>
          <div className={styles.liveActions}>
            <a
              href={buildHref("/editor")}
              className={styles.btnSolidBlack}
              onClick={(e) => {
                if (
                  e.metaKey ||
                  e.ctrlKey ||
                  e.shiftKey ||
                  e.altKey ||
                  e.button !== 0
                ) {
                  return;
                }
                e.preventDefault();
                onNavigate("/editor");
              }}
            >
              Continue Draft →
            </a>
            <a
              href={buildHref("/variants")}
              className={styles.btnOutlineBlack}
              onClick={(e) => {
                if (
                  e.metaKey ||
                  e.ctrlKey ||
                  e.shiftKey ||
                  e.altKey ||
                  e.button !== 0
                ) {
                  return;
                }
                e.preventDefault();
                onNavigate("/variants");
              }}
            >
              Manage Variants
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
