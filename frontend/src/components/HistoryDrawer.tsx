import React, { useRef, useState } from "react";
import type { Snapshot } from "../types/resume";
import {
  DUR,
  EASE_OUT,
  MOTION_CONDITIONS,
  STAGGER,
  gsap,
  useGSAP,
} from "../utils/motion";
import { ActionSweepBar } from "./ActionSweepBar";
import styles from "./Panels.module.css";

interface HistoryDrawerProps {
  snapshots: Snapshot[];
  canUndo: boolean;
  isBusy: boolean;
  onUndo: () => void;
  onSaveSnapshot: (label: string) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  snapshots,
  canUndo,
  isBusy,
  onUndo,
  onSaveSnapshot,
  onRestoreSnapshot,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const [label, setLabel] = useState("");
  const [actionKey, setActionKey] = useState(0);
  const [actionLabel, setActionLabel] = useState("SNAPSHOTS READY");

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from(panelRef.current, {
          y: 14,
          autoAlpha: 0,
          duration: DUR.fast,
          ease: EASE_OUT,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef }
  );

  useGSAP(
    () => {
      if (snapshots.length === 0) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_CONDITIONS, (context) => {
        if (context.conditions?.reduceMotion) {
          return;
        }
        gsap.from("[data-snap-item]", {
          x: -10,
          autoAlpha: 0,
          duration: DUR.micro,
          ease: EASE_OUT,
          stagger: STAGGER.tight,
          clearProps: "transform,opacity,visibility",
        });
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [snapshots.length] }
  );

  return (
    <section
      ref={panelRef}
      className={styles.panel}
      aria-label="Version History and Snapshots"
    >
      <div className={styles.row}>
        <h2 className={styles.title}>Snapshots &amp; Undo</h2>
        <button
          type="button"
          className={styles.btn}
          disabled={!canUndo}
          onClick={() => {
            setActionLabel("UNDID LAST EDIT");
            setActionKey((k) => k + 1);
            onUndo();
          }}
        >
          Undo Last Edit
        </button>
      </div>

      <ActionSweepBar
        triggerKey={actionKey}
        loading={isBusy}
        label={isBusy ? "SYNCING SNAPSHOT..." : actionLabel}
        tone={isBusy ? "yellow" : "green"}
      />

      <div className={styles.row}>
        <div className={styles.field} style={{ flex: "1 1 220px" }}>
          <label className={styles.label} htmlFor="snapshot-label-input">
            Snapshot Label
          </label>
          <input
            id="snapshot-label-input"
            className={styles.input}
            type="text"
            placeholder="e.g. Before 1-page trim"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={styles.btnPrimary}
          disabled={isBusy}
          onClick={() => {
            setActionLabel("SAVING SNAPSHOT...");
            setActionKey((k) => k + 1);
            onSaveSnapshot(label.trim() || `Snapshot ${new Date().toLocaleTimeString()}`);
            setLabel("");
          }}
        >
          Save Snapshot
        </button>
      </div>

      {snapshots.length === 0 ? (
        <p className={styles.hint}>
          No saved server snapshots yet. Save a snapshot before major edits to enable
          1-click restore.
        </p>
      ) : (
        <ul className={styles.list}>
          {snapshots.map((snap) => (
            <li key={snap.id} className={styles.listItem} data-snap-item>
              <div>
                <strong>{snap.label}</strong>
                <div className={styles.hint}>
                  {new Date(snap.createdAt).toLocaleString()}
                  {snap.variant ? ` | Variant: ${snap.variant.name}` : ""}
                </div>
              </div>
              <button
                type="button"
                className={styles.btn}
                disabled={isBusy}
                onClick={() => {
                  setActionLabel("RESTORING SNAPSHOT...");
                  setActionKey((k) => k + 1);
                  onRestoreSnapshot(snap.id);
                }}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
