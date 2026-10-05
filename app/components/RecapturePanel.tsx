"use client";

import React, { useState } from "react";
import type { AutomationPlan } from "@/lib/ai/planner";
import type { DiscoveredScreen } from "@/lib/scans/types";

interface RecapturePanelProps {
  scanId: string;
  accessToken: string;
  plan?: AutomationPlan;
  screens: DiscoveredScreen[];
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

async function fetchSnapshot(scanId: string, token: string): Promise<DiscoveredScreen[]> {
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`/api/scans/${scanId}`, { headers });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const snap = data?.snapshot || data;
  return Array.isArray(snap?.screens) ? snap.screens : [];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export default function RecapturePanel({ scanId, accessToken, plan, screens, onRefreshed }: RecapturePanelProps) {
  const steps = plan?.sections.flatMap((sec) => sec.steps) || [];
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const setRow = (id: string, patch: Partial<{ state: RowState; note: string }>): void => {
    if (patch.state) setStates((prev) => ({ ...prev, [id]: patch.state as RowState }));
    if (patch.note !== undefined) setNotes((prev) => ({ ...prev, [id]: patch.note as string }));
  };

  const runRecapture = async (stepId: string, title: string): Promise<void> => {
    setRow(stepId, { state: "working", note: "Queued — capturing figure…" });
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
      const res = await fetch(`/api/scans/${scanId}/recapture`, {
        method: "POST",
        headers,
        body: JSON.stringify({ stepId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && data.error) || "Failed to queue recapture");

      // Poll until a fresh screenshot lands for this step (up to ~6 min),
      // then rebuild the guide so the figure appears in place.
      let landed = false;
      for (let attempt = 0; attempt < 45 && !landed; attempt++) {
        await sleep(8000);
        const fresh = await fetchSnapshot(scanId, accessToken);
        if (screenForStep(fresh, title)) {
          landed = true;
          break;
        }
        setRow(stepId, { note: "Still capturing — holding for the figure…" });
      }
      if (!landed) throw new Error("Timed out waiting for the new figure (check scan findings).");
      setRow(stepId, { note: "Figure captured — rebuilding guide…" });
      const resynth = await fetch(`/api/scans/${scanId}/resynthesize`, { method: "POST", headers });
      if (!resynth.ok) throw new Error("Figure captured, but guide rebuild failed — use Re-generate.");
      await onRefreshed?.();
      setRow(stepId, { state: "done", note: "Done — figure is in the guide." });
    } catch (err) {
      setRow(stepId, { state: "failed", note: err instanceof Error ? err.message : "Recapture failed." });
    }
  };

  if (steps.length === 0) {
    return (
      <div className="glass-card" style={{ padding: "24px" }}>
        <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>No planned steps on this scan.</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", margin: 0 }}>
        Re-capture a single figure without re-running the whole scan. Missing figures show a retry button.
      </p>
      {steps.map((step) => {
        const shot = screenForStep(screens, step.title);
        const state = states[step.id] || "idle";
        const busy = state === "working";
        return (
          <div
            key={step.id}
            className="glass-card"
            style={{ padding: "12px 18px", background: "rgba(30, 41, 59, 0.4)", display: "flex", alignItems: "center", gap: "12px" }}
          >
            <span style={{ fontSize: "1rem" }}>{shot ? "✅" : state === "done" ? "✅" : "⚠️"}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "#e2e8f0" }}>{step.title}</div>
              <div style={{ fontSize: "0.75rem", color: shot ? "#34d399" : "#94a3b8" }}>
                {shot ? "Figure captured" : state === "done" ? "Figure captured" : notes[step.id] || "No screenshot — figure missing from guide"}
              </div>
            </div>
            {(!shot || state === "failed") && (
              <button
                className="btn-secondary"
                style={{ fontSize: "0.78rem", padding: "6px 14px", opacity: busy ? 0.6 : 1 }}
                disabled={busy}
                onClick={() => runRecapture(step.id, step.title)}
              >
                {busy ? "⏳ Capturing…" : state === "failed" ? "↻ Retry figure" : "📸 Re-generate figure"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
