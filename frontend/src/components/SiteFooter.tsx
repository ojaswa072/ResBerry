import React, { useRef } from "react";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  gsap,
  useGSAP,
} from "../utils/motion";
import { buildHref, type AppRoute, type WizardStepId } from "../utils/router";
import styles from "./SiteFooter.module.css";

interface SiteFooterProps {
  onNavigate: (route: AppRoute, step?: WizardStepId | null) => void;
  onOpenImport: () => void;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({
  onNavigate,
  onOpenImport,
}) => {
  const footerRef = useRef<HTMLElement | null>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-footer-cell]", {
          y: 16,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          stagger: 0.06,
          clearProps: "transform,opacity,visibility",
          scrollTrigger: {
            trigger: footerRef.current,
            start: "top 95%",
            once: true,
          },
        });
      });
      return () => mm.revert();
    },
    { scope: footerRef }
  );

  const navLink = (
    event: React.MouseEvent<HTMLAnchorElement>,
    route: AppRoute,
    step?: WizardStepId | null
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
    onNavigate(route, step);
  };

  return (
    <footer ref={footerRef} className={styles.footer}>
      <div className={styles.grid}>
        <div className={`${styles.cell} ${styles.brandCell}`} data-footer-cell>
          <span className={styles.heading}>ResBerry Architecture</span>
          <h2 className={styles.brandTitle}>ATS-Safe LaTeX Grid</h2>
          <p className={styles.copy}>
            Local-first drafts, offline Tectonic 0.17.0 typesetting with ligature-free
            text streams, SHA-256 PDF caching, and zero tracking pixels chasing you
            across the internet.
          </p>
        </div>

        <div className={styles.cell} data-footer-cell>
          <h3 className={styles.heading}>Workspace Routes</h3>
          <ul className={styles.linkList}>
            <li>
              <a
                className={styles.link}
                href={buildHref("/")}
                onClick={(e) => navLink(e, "/")}
              >
                Home Overview
              </a>
            </li>
            <li>
              <a
                className={styles.link}
                href={buildHref("/editor", "basics")}
                onClick={(e) => navLink(e, "/editor", "basics")}
              >
                9-Step Resume Editor
              </a>
            </li>
            <li>
              <a
                className={styles.link}
                href={buildHref("/variants")}
                onClick={(e) => navLink(e, "/variants")}
              >
                Tailored Variants Manager
              </a>
            </li>
            <li>
              <a
                className={styles.link}
                href={buildHref("/style")}
                onClick={(e) => navLink(e, "/style")}
              >
                Typography &amp; Auto-Fit
              </a>
            </li>
          </ul>
        </div>

        <div className={styles.cell} data-footer-cell>
          <h3 className={styles.heading}>Data &amp; Verification</h3>
          <ul className={styles.linkList}>
            <li>
              <a
                className={styles.link}
                href={buildHref("/editor", "review")}
                onClick={(e) => navLink(e, "/editor", "review")}
              >
                Export PDF / .tex / Delete My Data
              </a>
            </li>
            <li>
              <a
                className={styles.link}
                href={buildHref("/editor", "experience")}
                onClick={(e) => navLink(e, "/editor", "experience")}
              >
                Edit Experience Bullets
              </a>
            </li>
            <li>
              <a
                className={styles.link}
                href={buildHref("/editor", "skills")}
                onClick={(e) => navLink(e, "/editor", "skills")}
              >
                Update Technical Skills
              </a>
            </li>
            <li>
              <button
                type="button"
                className={styles.link}
                style={{ border: 0, background: "transparent", padding: 0 }}
                onClick={onOpenImport}
              >
                Import PDF, .tex, or .txt
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div className={styles.bottomBar}>
        <span>RESBERRY — PRIVACY-FIRST • WCAG 2.2 AA/AAA • ZERO ANALYTICS</span>
        <span>
          FOR RECRUITERS, ATS BOTS, AND ANYONE WHO HAS BEEN PERSONALLY VICTIMIZED BY
          WORD MARGINS
        </span>
      </div>
    </footer>
  );
};
