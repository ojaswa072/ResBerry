import React, { useRef, useState } from "react";
import type { ColorSchemePreference } from "../state/useResumeStore";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  useGSAP,
} from "../utils/motion";
import { buildHref, type AppRoute, type WizardStepId } from "../utils/router";
import styles from "./SiteHeader.module.css";

interface SiteHeaderProps {
  route: AppRoute;
  variantCount: number;
  aiOpen: boolean;
  historyOpen: boolean;
  colorScheme: ColorSchemePreference;
  onNavigate: (route: AppRoute, step?: WizardStepId | null) => void;
  onOpenImport: () => void;
  onToggleAi: () => void;
  onToggleHistory: () => void;
  onChangeColorScheme: (next: ColorSchemePreference) => void;
}

const ResBerryMark: React.FC = () => (
  <img
    className={styles.brandMark}
    src="/logo.png"
    alt=""
    width={40}
    height={40}
    aria-hidden="true"
  />
);

export const SiteHeader: React.FC<SiteHeaderProps> = ({
  route,
  variantCount,
  aiOpen,
  historyOpen,
  colorScheme,
  onNavigate,
  onOpenImport,
  onToggleAi,
  onToggleHistory,
  onChangeColorScheme,
}) => {
  const headerRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-header-anim]", {
          y: -10,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          stagger: STAGGER.tight,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: headerRef }
  );

  useGSAP(
    () => {
      if (!menuOpen) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-drawer-item]", {
          y: -8,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          stagger: 0.025,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: headerRef, dependencies: [menuOpen] }
  );

  const handleLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    target: AppRoute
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
    setMenuOpen(false);
    onNavigate(target);
  };

  return (
    <header ref={headerRef} className={styles.header}>
      <div className={styles.bar}>
        <a
          href="/"
          className={styles.brandCell}
          data-header-anim
          onClick={(e) => handleLinkClick(e, "/")}
        >
          <ResBerryMark />
          <span className={styles.brandWordmark}>
            <span className={styles.brandName}>ResBerry</span>
            <span className={styles.brandTag}>LaTeX Resume Grid</span>
          </span>
        </a>

        <nav className={styles.desktopNav} aria-label="Primary Navigation">
          <div className={styles.navLinks}>
            <a
              href={buildHref("/")}
              className={`${styles.navLink} ${route === "/" ? styles.navLinkActive : ""}`}
              aria-current={route === "/" ? "page" : undefined}
              data-header-anim
              onClick={(e) => handleLinkClick(e, "/")}
            >
              Home
            </a>
            <a
              href={buildHref("/editor")}
              className={`${styles.navLink} ${
                route === "/editor" ? styles.navLinkActive : ""
              }`}
              aria-current={route === "/editor" ? "page" : undefined}
              data-header-anim
              onClick={(e) => handleLinkClick(e, "/editor")}
            >
              Editor
            </a>
            <a
              href={buildHref("/variants")}
              className={`${styles.navLink} ${
                route === "/variants" ? styles.navLinkActive : ""
              }`}
              aria-current={route === "/variants" ? "page" : undefined}
              data-header-anim
              onClick={(e) => handleLinkClick(e, "/variants")}
            >
              Variants ({variantCount})
            </a>
            <a
              href={buildHref("/style")}
              className={`${styles.navLink} ${
                route === "/style" ? styles.navLinkActive : ""
              }`}
              aria-current={route === "/style" ? "page" : undefined}
              data-header-anim
              onClick={(e) => handleLinkClick(e, "/style")}
            >
              Style &amp; Fit
            </a>
          </div>
        </nav>

        <div className={styles.rightCluster}>
          <div className={styles.desktopTools}>
            <button
              type="button"
              className={styles.toolBtn}
              data-header-anim
              onClick={onOpenImport}
            >
              Import
            </button>
            <button
              type="button"
              className={`${styles.toolBtn} ${aiOpen ? styles.toolBtnActive : ""}`}
              aria-expanded={aiOpen}
              data-header-anim
              onClick={onToggleAi}
            >
              AI Patch
            </button>
            <button
              type="button"
              className={`${styles.toolBtn} ${historyOpen ? styles.toolBtnActive : ""}`}
              aria-expanded={historyOpen}
              data-header-anim
              onClick={onToggleHistory}
            >
              Snapshots
            </button>
            <label className="sr-only" htmlFor="color-scheme-select">
              Color Theme
            </label>
            <select
              id="color-scheme-select"
              className={styles.themeSelect}
              value={colorScheme}
              data-header-anim
              onChange={(e) =>
                onChangeColorScheme(e.target.value as ColorSchemePreference)
              }
            >
              <option value="light">Theme: Light</option>
              <option value="dark">Theme: Dark</option>
              <option value="system">Theme: System</option>
            </select>
          </div>

          <a
            href={route === "/" ? buildHref("/editor") : buildHref("/editor", "review")}
            className={styles.ctaCell}
            data-header-anim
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
              setMenuOpen(false);
              onNavigate("/editor", route === "/" ? "basics" : "review");
            }}
          >
            {route === "/" ? "Open Editor →" : "Export →"}
          </a>

          <button
            type="button"
            className={styles.menuToggle}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav-drawer"
          className={styles.mobileDrawer}
          aria-label="Mobile Navigation"
        >
          <a
            href={buildHref("/")}
            className={`${styles.drawerItem} ${
              route === "/" ? styles.drawerItemActive : ""
            }`}
            data-drawer-item
            onClick={(e) => handleLinkClick(e, "/")}
          >
            Home
          </a>
          <a
            href={buildHref("/editor")}
            className={`${styles.drawerItem} ${
              route === "/editor" ? styles.drawerItemActive : ""
            }`}
            data-drawer-item
            onClick={(e) => handleLinkClick(e, "/editor")}
          >
            Editor
          </a>
          <a
            href={buildHref("/variants")}
            className={`${styles.drawerItem} ${
              route === "/variants" ? styles.drawerItemActive : ""
            }`}
            data-drawer-item
            onClick={(e) => handleLinkClick(e, "/variants")}
          >
            Variants ({variantCount})
          </a>
          <a
            href={buildHref("/style")}
            className={`${styles.drawerItem} ${
              route === "/style" ? styles.drawerItemActive : ""
            }`}
            data-drawer-item
            onClick={(e) => handleLinkClick(e, "/style")}
          >
            Style &amp; Fit
          </a>
          <button
            type="button"
            className={styles.drawerItem}
            data-drawer-item
            onClick={() => {
              setMenuOpen(false);
              onOpenImport();
            }}
          >
            Import / Sample
          </button>
          <button
            type="button"
            className={`${styles.drawerItem} ${aiOpen ? styles.drawerItemActive : ""}`}
            data-drawer-item
            onClick={() => {
              setMenuOpen(false);
              onToggleAi();
            }}
          >
            AI Patch
          </button>
          <button
            type="button"
            className={`${styles.drawerItem} ${
              historyOpen ? styles.drawerItemActive : ""
            }`}
            data-drawer-item
            onClick={() => {
              setMenuOpen(false);
              onToggleHistory();
            }}
          >
            Snapshots
          </button>
          <a
            href={buildHref("/editor", "review")}
            className={styles.drawerItem}
            data-drawer-item
            onClick={(e) => {
              e.preventDefault();
              setMenuOpen(false);
              onNavigate("/editor", "review");
            }}
          >
            Review &amp; Export
          </a>
          <div className={styles.drawerThemeRow} data-drawer-item>
            <label className={styles.drawerThemeLabel} htmlFor="mobile-theme-select">
              Color Theme
            </label>
            <select
              id="mobile-theme-select"
              className={styles.drawerSelect}
              value={colorScheme}
              onChange={(e) =>
                onChangeColorScheme(e.target.value as ColorSchemePreference)
              }
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </div>
        </nav>
      )}
    </header>
  );
};
