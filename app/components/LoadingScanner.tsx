"use client";

import type { ScanSnapshot, ScanStage } from "@/lib/scans/types";

const STAGES: Array<{ id: ScanStage; label: string; detail: string }> = [
  { id: "queued", label: "Preparing the capture", detail: "Assigning a secure browser worker" },
  { id: "authenticating", label: "Signing in to WordPress", detail: "Verifying the temporary account" },
  { id: "discovering", label: "Reading the site structure", detail: "Finding pages, plugins, and editing tools" },
  { id: "planning", label: "Building the capture plan", detail: "Turning the site into a verified workflow" },
  { id: "ai_exploring", label: "Inspecting WordPress workflows", detail: "Checking the paths an editor will use" },
  { id: "capturing_evidence", label: "Capturing the interface", detail: "Running each step and recording the screen" },
  { id: "visual_review", label: "Checking the screenshots", detail: "Confirming every capture is clear and correct" },
  { id: "synthesizing", label: "Writing the guidebook", detail: "Turning verified evidence into instructions" },
  { id: "quality_review", label: "Reviewing the handover", detail: "Checking accuracy, order, and completeness" },
  { id: "rendering_pdf", label: "Preparing the PDF", detail: "Laying out the client-ready deliverable" },
  { id: "finalizing", label: "Finishing the guidebook", detail: "Packaging the guide and its supporting assets" },
];

export default function LoadingScanner({ snapshot, onCancel, cancelling }: { snapshot: ScanSnapshot; onCancel: () => void; cancelling?: boolean }) {
  const activeIndex = Math.max(0, STAGES.findIndex((stage) => stage.id === snapshot.stage));
  const progress = snapshot.progress;
  const plan = snapshot.plan;
  const totalSteps = plan ? plan.sections.flatMap((section) => section.steps).length : progress.discoveredUrls || 6;
  const completedSteps = progress.screensCaptured;
  const stepPercent = Math.min(95, Math.round((completedSteps / (totalSteps || 1)) * 100)) || 5;
  const currentStage = STAGES[activeIndex];
  const completedSections = progress.completedSections || [];
  const plannedSteps = plan?.sections.flatMap((section) => section.steps) ?? [];

  return (
    <section className="scan-monitor" aria-labelledby="scan-title">
      <header className="scan-monitor-heading">
        <div className="scan-monitor-title">
          <h1 id="scan-title">{snapshot.title || plan?.guideTitle || "Building your WordPress guidebook"}</h1>
          <a href={snapshot.siteUrl} target="_blank" rel="noreferrer">{snapshot.siteUrl}</a>
        </div>
        <div className="scan-progress-value" aria-label={`${stepPercent} percent complete`}>
          <strong>{stepPercent}%</strong><span>Complete</span>
        </div>
      </header>

      <div className="scan-progress" role="progressbar" aria-label="Guidebook capture progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stepPercent}>
        <span style={{ transform: `scaleX(${stepPercent / 100})` }} />
      </div>

      <div className="scan-current-status" aria-live="polite">
        <span className="scan-live-mark" aria-hidden="true" />
        <div><strong>{currentStage.label}</strong><p>{currentStage.detail}</p></div>
        <span>Stage {activeIndex + 1} of {STAGES.length}</span>
      </div>

      <div className="scan-monitor-grid">
        <section className="scan-pipeline" aria-labelledby="pipeline-title">
          <div className="scan-section-heading"><h2 id="pipeline-title">Capture progress</h2><p>Guidebook completes each check in order.</p></div>
          <ol className="scan-stage-list">
            {STAGES.map((stage, index) => {
              const done = index < activeIndex;
              const active = index === activeIndex;
              return (
                <li className={done ? "done" : active ? "active" : ""} key={stage.id} aria-current={active ? "step" : undefined}>
                  <span className="scan-stage-mark" aria-hidden="true">{done ? <svg viewBox="0 0 16 16"><path d="m3.5 8.2 2.7 2.7 6.3-6.3" /></svg> : <span />}</span>
                  <div><strong>{stage.label}</strong><small>{stage.detail}</small></div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="scan-evidence" aria-labelledby="evidence-title">
          <div className="scan-section-heading"><h2 id="evidence-title">Live evidence</h2><p>Verified output from the current run.</p></div>
          <dl className="scan-metrics">
            <Metric value={progress.screensCaptured} label="Screens captured" />
            <Metric value={progress.processedUrls} label="Pages inspected" />
            <Metric value={progress.inventoryRecords} label="Content records" />
            <Metric value={progress.skippedActions} label="Unsafe actions blocked" />
          </dl>

          {plannedSteps.length > 0 && (
            <div className="scan-plan">
              <div className="scan-plan-heading"><h3>Capture plan</h3><span>{completedSteps} of {totalSteps}</span></div>
              <div className="scan-plan-list">
                {plannedSteps.slice(Math.max(0, completedSteps - 1), completedSteps + 4).map((step, index) => {
                  const absoluteIndex = Math.max(0, completedSteps - 1) + index;
                  const captured = absoluteIndex < completedSteps;
                  const current = absoluteIndex === completedSteps && snapshot.stage === "capturing_evidence";
                  return <div className={captured ? "done" : current ? "active" : ""} key={step.id}><span>{step.stepNumber}</span><p><strong>{step.title}</strong><small>{step.urlPath}</small></p></div>;
                })}
              </div>
            </div>
          )}

          <div className="scan-discovery">
            <h3>WordPress features</h3>
            {snapshot.detectedComponents.length ? <ul>{snapshot.detectedComponents.map((item) => <li key={item}>{item}</li>)}</ul> : <p>Discovery is in progress. Features will appear here as they are verified.</p>}
          </div>

          {(completedSections.length > 0 || progress.failedSection) && (
            <div className="scan-run-note">
              {completedSections.length > 0 && <p><strong>Completed:</strong> {completedSections.join(", ")}</p>}
              {progress.failedSection && <p className="error"><strong>Needs attention:</strong> {progress.failedSection}</p>}
            </div>
          )}

          <button className="scan-cancel" type="button" onClick={onCancel} disabled={cancelling}>{cancelling ? "Cancelling scan…" : "Cancel scan"}</button>
        </section>
      </div>
    </section>
  );
}

function Metric({ value, label }: { value: number; label: string }) {
  return <div><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>;
}
