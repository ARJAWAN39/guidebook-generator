"use client";

import type { ScanSnapshot, ScanStage } from "@/lib/scans/types";

const STAGES: Array<{ id: ScanStage; label: string; icon: string }> = [
  { id: "queued", label: "Waiting for browser worker", icon: "⏳" },
  { id: "authenticating", label: "Authenticating with WordPress", icon: "🔐" },
  { id: "discovering", label: "Analyzing site structure & plugins", icon: "🔍" },
  { id: "planning", label: "AI creating step-by-step browser plan", icon: "🧠" },
  { id: "ai_exploring", label: "AI inspecting WordPress workflows", icon: "🧭" },
  { id: "capturing_evidence", label: "Playwright executing steps & annotating UI", icon: "📸" },
  { id: "visual_review", label: "AI checking screenshot correctness", icon: "👁️" },
  { id: "synthesizing", label: "AI writing client guidebook", icon: "✍️" },
  { id: "quality_review", label: "AI reviewing guidebook quality", icon: "✅" },
  { id: "rendering_pdf", label: "Rendering PDF deliverable", icon: "📄" },
  { id: "finalizing", label: "Finalizing guidebook and assets", icon: "📦" },
];

export default function LoadingScanner({ snapshot, onCancel, cancelling }: { snapshot: ScanSnapshot; onCancel: () => void; cancelling?: boolean }) {
  const activeIndex = Math.max(0, STAGES.findIndex((stage) => stage.id === snapshot.stage));
  const progress = snapshot.progress;
  const plan = snapshot.plan;
  const totalSteps = plan ? plan.sections.flatMap((s) => s.steps).length : progress.discoveredUrls || 6;
  const completedSteps = progress.screensCaptured;
  const stepPercent = Math.min(95, Math.round((completedSteps / (totalSteps || 1)) * 100)) || 5;
  const completedSections = progress.completedSections || [];
  const currentSection = progress.currentSection;

  return (
    <div style={{ maxWidth: 1000, margin: "20px auto", display: "grid", gap: 24 }}>
      <section className="glass-card scan-status-card" style={{ padding: "24px 32px" }}>
        <div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "6px" }}>
            <span className="badge badge-indigo">AI Guidebook Generator</span>
            <span className="badge badge-emerald">{snapshot.stage.replace("_", " ").toUpperCase()}</span>
          </div>
          <h2 style={{ fontSize: "1.6rem", fontWeight: "700", color: "#f8fafc" }}>
            {snapshot.title || plan?.guideTitle || "Generating WordPress User Guide"}
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginTop: "4px" }}>
            Target: <a href={snapshot.siteUrl} target="_blank" rel="noreferrer" style={{ color: "#38bdf8", textDecoration: "underline" }}>{snapshot.siteUrl}</a>
          </p>
          {snapshot.prompt && (
            <p style={{ marginTop: "10px", fontSize: "0.85rem", color: "#a5b4fc", background: "rgba(99, 102, 241, 0.1)", padding: "6px 12px", borderRadius: "6px" }}>
              <strong>Prompt:</strong> &ldquo;{snapshot.prompt}&rdquo;
            </p>
          )}
        </div>
        <div className="progress-orb">{stepPercent}%</div>
      </section>

      <div className="progress-track"><div style={{ width: `${stepPercent}%` }} /></div>

      {(currentSection || completedSections.length > 0) && (
        <div style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
          <span>
            {completedSections.length > 0 ? `Sections done: ${completedSections.join(", ")}` : "Starting sections…"}
          </span>
          {currentSection && !completedSections.includes(currentSection) && (
            <span className="badge badge-indigo">Capturing: {currentSection}</span>
          )}
          {progress.failedSection && (
            <span className="badge badge-pink">Failed section: {progress.failedSection} — retry available</span>
          )}
        </div>
      )}

      <div className="scan-layout">
        {/* Left column: Pipeline stages */}
        <section className="glass-card stage-list">
          <h3>AI Pipeline Stages</h3>
          {STAGES.map((stage, index) => {
            const done = index < activeIndex;
            const active = index === activeIndex;
            return (
              <div className={`stage-row ${active ? "active" : ""}`} key={stage.id} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span>{done ? "✅" : active ? "🔄" : stage.icon}</span>
                <p style={{ fontWeight: active ? 600 : 400, color: active ? "#38bdf8" : done ? "#f8fafc" : "var(--text-muted)" }}>
                  {stage.label}
                </p>
              </div>
            );
          })}
        </section>

        {/* Right column: Action Plan or Live Metrics */}
        <section className="glass-card live-metrics">
          {plan ? (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                <h3 style={{ margin: 0 }}>Planned Playwright Actions</h3>
                <span className="badge badge-pink">{completedSteps} / {totalSteps} Captured</span>
              </div>
              <div style={{ display: "grid", gap: "8px", maxHeight: "260px", overflowY: "auto", paddingRight: "4px" }}>
                {plan.sections.flatMap((s) => s.steps).map((step, idx) => {
                  const isCaptured = idx < completedSteps;
                  const isCurrent = idx === completedSteps && snapshot.stage === "capturing_evidence";
                  return (
                    <div
                      key={step.id}
                      style={{
                        padding: "8px 12px",
                        borderRadius: "8px",
                        background: isCurrent ? "rgba(56, 189, 248, 0.15)" : isCaptured ? "rgba(16, 185, 129, 0.1)" : "rgba(30, 41, 59, 0.4)",
                        border: `1px solid ${isCurrent ? "#38bdf8" : isCaptured ? "rgba(16, 185, 129, 0.3)" : "rgba(255, 255, 255, 0.05)"}`,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "0.85rem"
                      }}
                    >
                      <div>
                        <strong>Step {step.stepNumber}:</strong> {step.title}
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{step.urlPath}</div>
                      </div>
                      <span>{isCaptured ? "✅" : isCurrent ? "📸" : "⏳"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <h3>Live Metrics</h3>
              <div className="metric-grid">
                <Metric value={progress.screensCaptured} label="Annotated Screens" />
                <Metric value={progress.processedUrls} label="Pages Inspected" />
                <Metric value={progress.inventoryRecords} label="Content Records" />
                <Metric value={progress.skippedActions} label="Safe Guard Blocks" />
              </div>
            </div>
          )}

          <div className="detected-list" style={{ marginTop: "16px" }}>
            <span>Detected WordPress Features</span>
            <div>
              {snapshot.detectedComponents.length ? (
                snapshot.detectedComponents.map((item) => <span className="badge badge-emerald" key={item}>{item}</span>)
              ) : (
                <small>Discovery in progress…</small>
              )}
            </div>
          </div>

          <button className="btn-secondary" onClick={onCancel} disabled={cancelling} style={{ marginTop: "12px" }}>
            {cancelling ? "Cancelling…" : "Cancel Scan"}
          </button>
        </section>
      </div>
    </div>
  );
}

function Metric({ value, label }: { value: number; label: string }) {
  return <div className="metric"><strong>{value.toLocaleString()}</strong><span>{label}</span></div>;
}
