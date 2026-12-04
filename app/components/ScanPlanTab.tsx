"use client";

import Link from "next/link";
import { useScanReport } from "./ScanReportContext";

export default function ScanPlanTab() {
  const { snapshot } = useScanReport();

  if (!snapshot.plan) {
    return (
      <section className="sr-diag-stage">
        <div className="sr-empty-card">
          <h2>No capture plan recorded</h2>
          <p>This scan did not save a structured step plan.</p>
          <Link href={`/scans/${snapshot.id}/guidebook`} className="result-secondary-action">
            ← Back to guidebook
          </Link>
        </div>
      </section>
    );
  }

  const sections = snapshot.plan.sections || [];
  const totalSteps = sections.reduce((sum, s) => sum + s.steps.length, 0);
  const uniquePaths = new Set(
    sections.flatMap((s) => s.steps.map((step) => step.urlPath).filter(Boolean)),
  ).size;

  return (
    <section className="sr-diag-stage" aria-label="Capture plan">
      <div className="sr-diag-head">
        <h2>Capture plan</h2>
        {snapshot.plan.summary && <p>{snapshot.plan.summary}</p>}
      </div>

      <div className="sr-ledger cols-3">
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Chapters</span>
          <strong className="sr-ledger-val">{sections.length}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Planned steps</span>
          <strong className="sr-ledger-val">{totalSteps}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Target routes</span>
          <strong className="sr-ledger-val">{uniquePaths}</strong>
        </div>
      </div>

      <div className="sr-plan-list">
        {sections.map((section, secIdx) => (
          <article key={secIdx} className="sr-panel sr-plan-section">
            <header className="sr-panel-head">
              <div className="sr-plan-sec-title">
                <span className="sr-index-num">{String(secIdx + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{section.title}</h3>
                  {section.description && <p>{section.description}</p>}
                </div>
              </div>
              <span className="sr-meta-count">
                {section.steps.length} step{section.steps.length === 1 ? "" : "s"}
              </span>
            </header>

            <ol className="sr-plan-steps">
              {section.steps.map((step) => (
                <li key={step.id} className="sr-plan-step">
                  <span className="sr-step-idx">{String(step.stepNumber).padStart(2, "0")}</span>
                  <div className="sr-step-body">
                    <div className="sr-step-top">
                      <strong>{step.title}</strong>
                      <span className="sr-status-bar is-ok">{step.action}</span>
                    </div>
                    {step.instruction && <p className="sr-step-desc">{step.instruction}</p>}
                    <div className="sr-step-meta">
                      <code>{step.urlPath || "/"}</code>
                      {step.highlightSelectors.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <code className="sr-step-sel">{step.highlightSelectors.join(", ")}</code>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </article>
        ))}
      </div>
    </section>
  );
}
