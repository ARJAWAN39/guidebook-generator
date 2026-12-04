"use client";

import Link from "next/link";
import { useScanReport } from "./ScanReportContext";
import RecapturePanel from "./RecapturePanel";

export default function ScanMissingFiguresTab() {
  const { snapshot, refreshSnapshot } = useScanReport();

  if (snapshot.status !== "partial" && !snapshot.plan) {
    return (
      <section className="glass-card" style={{ padding: "36px", textAlign: "center" }}>
        <h2 style={{ marginBottom: 8 }}>All planned figures verified</h2>
        <p style={{ color: "var(--text-secondary)", marginBottom: 16 }}>
          No missing figures remain for this scan.
        </p>
        <Link href={`/scans/${snapshot.id}/guidebook`} className="btn-shinjiru-secondary">
          ← Back to Guidebook
        </Link>
      </section>
    );
  }

  return (
    <section className="glass-card" style={{ padding: "32px" }}>
      <h2 style={{ marginBottom: "8px" }}>Fix Missing Figures</h2>
      <p style={{ color: "var(--text-secondary)", marginBottom: "24px" }}>
        Re-capture one figure at a time without re-running the whole scan. The guide rebuilds itself when the new screenshot lands.
      </p>
      <RecapturePanel
        scanId={snapshot.id}
        plan={snapshot.plan}
        screens={snapshot.screens}
        findings={snapshot.recentFindings}
        onRefreshed={refreshSnapshot}
      />
    </section>
  );
}
