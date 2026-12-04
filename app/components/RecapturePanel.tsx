"use client";

import React, { useState } from "react";
import type { AutomationPlan } from "@/lib/ai/planner";
import type { DiscoveredScreen, ScanFindingEntry } from "@/lib/scans/types";

interface RecapturePanelProps {
  scanId: string;
  plan?: AutomationPlan;
  screens: DiscoveredScreen[];
  findings?: ScanFindingEntry[];
  onRefreshed?: () => Promise<void> | void;
}

type RowState = "idle" | "working" | "done" | "failed";

function screenForStep(screens: DiscoveredScreen[], title: string): DiscoveredScreen | undefined {
  const want = title.toLowerCase();
  return screens.find(
    (s) =>
      (s.title || "").toLowerCase() === want && (s.screenshotUrl || s.fullPageScreenshotUrl),
  );
}

async function fetchSnapshot(scanId: string): Promise<DiscoveredScreen[]> {
  const res = await fetch(`/api/scans/${scanId}`);
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const snap = data?.snapshot || data;
  return Array.isArray(snap?.screens) ? snap.screens : [];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export default function RecapturePanel({ scanId, plan, screens, findings, onRefreshed }: RecapturePanelProps) {
  const steps = plan?.sections.flatMap((sec) => sec.steps) || [];
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const diagnosticForStep = (stepId: string, title: string): string | undefined => {
    if (!findings || findings.length === 0) return undefined;
    const hit = findings.find(
      (f) =>
        (f.kind === "step_failed" || f.kind === "annotation_failed" || f.kind === "recapture_failed" || f.kind === "empty_annotation") &&
        (f.metadata?.stepId === stepId ||
          String(f.metadata?.title || "").toLowerCase() === title.toLowerCase() ||
          f.message.includes(`(${stepId})`) ||
          f.message.toLowerCase().startsWith(title.toLowerCase())),
    );
    return hit?.message;
  };
  const setRow = (id: string, patch: Partial<{ state: RowState; note: string }>): void => {
    if (patch.state) setStates((prev) => ({ ...prev, [id]: patch.state as RowState }));
    if (patch.note !== undefined) setNotes((prev) => ({ ...prev, [id]: patch.note as string }));
  };

  const runRecapture = async (stepId: string, title: string): Promise<void> => {
    setRow(stepId, { state: "working", note: "Queued — capturing figure…" });
    try {
      const res = await fetch(`/api/scans/${scanId}/recapture`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && data.error) || "Failed to queue recapture");

      // Poll until a fresh screenshot lands for this step (up to ~6 min),
      // then rebuild the guide so the figure appears in place.
      let landed = false;
      for (let attempt = 0; attempt < 45 && !landed; attempt++) {
        await sleep(8000);
        const fresh = await fetchSnapshot(scanId);
        if (screenForStep(fresh, title)) {
          landed = true;
          break;
        }
        setRow(stepId, { note: "Still capturing — holding for the figure…" });
      }
      if (!landed) throw new Error("Timed out waiting for the new figure (check scan findings).");
      setRow(stepId, { note: "Figure captured — rebuilding guide…" });
      const resynth = await fetch(`/api/scans/${scanId}/resynthesize`, { method: "POST", headers: { "Content-Type": "application/json" } });
      if (!resynth.ok) throw new Error("Figure captured, but guide rebuild failed — use Re-generate.");
      await onRefreshed?.();
      setRow(stepId, { state: "done", note: "Done — figure is in the guide." });
    } catch (err) {
      setRow(stepId, { state: "failed", note: err instanceof Error ? err.message : "Recapture failed." });
    }
  };

  if (steps.length === 0) {
    return (
      <div className="repair-empty">
        <p>No planned steps on this scan.</p>
      </div>
    );
  }

  return (
    <div className="repair-list">
      <p className="repair-intro">
        Re-capture a single figure without re-running the whole scan. Missing figures show a retry button.
      </p>
      {steps.map((step) => {
        const shot = screenForStep(screens, step.title);
        const state = states[step.id] || "idle";
        const busy = state === "working";
        return (
          <div key={step.id} className={`repair-row ${shot || state === "done" ? "complete" : state}`}>
            <span className="repair-mark" aria-hidden="true" />
            <div className="repair-copy">
              <strong>
                {step.stepNumber}. {step.title} <small style={{ opacity: 0.65 }}>({step.id})</small>
              </strong>
              <span>
                {shot
                  ? "Figure captured & verified"
                  : state === "done"
                    ? "Figure captured & verified"
                    : notes[step.id] || diagnosticForStep(step.id, step.title) || "No screenshot — figure missing from guide"}
              </span>
            </div>
            {(!shot || state === "failed") && (
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() => runRecapture(step.id, step.title)}
              >
                {busy ? "Capturing…" : state === "failed" ? "Retry figure" : "Regenerate figure"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
