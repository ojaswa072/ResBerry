import React, { useRef } from "react";
import {
  EASE_OUT,
  EASE_SNAP,
  MOTION_CONDITIONS,
  gsap,
  useGSAP,
} from "../utils/motion";
import styles from "./ActionSweepBar.module.css";

interface ActionSweepBarProps {
  /** Monotonically increasing counter; bumps trigger a crisp millisecond sweep. */
  triggerKey: number;
  /** Keep sweeping while an async request (save/download/compile) is in flight. */
  loading?: boolean;
  label?: string;
  tone?: "cyan" | "yellow" | "green" | "coral" | "black";
  tight?: boolean;
}

export const ActionSweepBar: React.FC<ActionSweepBarProps> = ({
  triggerKey,
  loading = false,
  label,
  tone = "cyan",
  tight = false,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const isFirstRender = useRef(true);

  useGSAP(
    () => {
      const fill = fillRef.current;
      if (!fill) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        const reduceMotion = Boolean(context.conditions?.reduceMotion);
        if (loading) {
          if (reduceMotion) {
            gsap.set(fill, { scaleX: 1, autoAlpha: 1, transformOrigin: "left center" });
            return;
          }
          gsap.fromTo(
            fill,
            { scaleX: 0.12, xPercent: -15, autoAlpha: 1, transformOrigin: "left center" },
            {
              scaleX: 0.55,
              xPercent: 190,
              duration: 0.62,
              ease: "power2.inOut",
              repeat: -1,
            }
          );
          return;
        }

        if (isFirstRender.current) {
          isFirstRender.current = false;
          gsap.set(fill, { scaleX: 0, xPercent: 0, autoAlpha: 0 });
          return;
        }

        if (triggerKey <= 0) {
          return;
        }

        if (reduceMotion) {
          gsap.set(fill, { scaleX: 1, xPercent: 0, autoAlpha: 1 });
          return;
        }

        const tl = gsap.timeline({ overwrite: true });
        tl.set(fill, {
          scaleX: 0,
          xPercent: 0,
          autoAlpha: 1,
          transformOrigin: "left center",
        })
          .to(fill, {
            scaleX: 1,
            duration: 0.24,
            ease: EASE_SNAP,
          })
          .to(fill, {
            autoAlpha: 0,
            duration: 0.18,
            ease: EASE_OUT,
            delay: 0.08,
          });
      });
      return () => mm.revert();
    },
    { scope: wrapRef, dependencies: [triggerKey, loading] }
  );

  return (
    <div ref={wrapRef} aria-hidden="true">
      <div className={`${styles.track} ${tight ? styles.trackTight : ""}`}>
        <div
          ref={fillRef}
          className={`${styles.fill} ${styles[tone]}`}
        />
      </div>
      {label && (
        <div
          className={`${styles.statusRow} ${
            loading
              ? styles.statusRowCyan
              : triggerKey > 0
                ? styles.statusRowDone
                : ""
          }`}
        >
          <span>{label}</span>
          <span>{loading ? "WORKING..." : "READY"}</span>
        </div>
      )}
    </div>
  );
};
