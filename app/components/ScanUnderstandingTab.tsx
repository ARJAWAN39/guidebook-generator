"use client";

import Link from "next/link";
import { useScanReport } from "./ScanReportContext";

function formatLabel(raw: string): string {
  const cleaned = raw.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Standard";
}

export default function ScanUnderstandingTab() {
  const { snapshot } = useScanReport();
  const understanding = snapshot.understanding?.siteName ? snapshot.understanding : null;

  if (!understanding) {
    return (
      <section className="sr-diag-stage">
        <div className="sr-empty-card">
          <h2>System understanding unavailable</h2>
          <p>No site model or workflow analysis was saved for this scan.</p>
          <Link href={`/scans/${snapshot.id}/guidebook`} className="result-secondary-action">
            ← Back to guidebook
          </Link>
        </div>
      </section>
    );
  }

  const observedCtas = understanding.commerceSignals?.observedCtas ?? [];

  return (
    <section className="sr-diag-stage" aria-label="System understanding">
      <div className="sr-diag-head">
        <h2>System understanding</h2>
        {understanding.workflowSummary && <p>{understanding.workflowSummary}</p>}
      </div>

      <div className="sr-ledger cols-3">
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Business type</span>
          <strong className="sr-ledger-val is-text">{formatLabel(understanding.businessType)}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Commerce mode</span>
          <strong className="sr-ledger-val is-text">{formatLabel(understanding.commerceMode)}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Representative figures</span>
          <div className="sr-ledger-row">
            <strong className="sr-ledger-val">
              {understanding.deduplication.representativeScreenshots}
            </strong>
            <span className="sr-ledger-unit">
              of {understanding.deduplication.inputScreenshots} captured
            </span>
          </div>
        </div>
      </div>

      {understanding.commerceMode === "catalog_inquiry" && (
        <div className="sr-callout is-warn">
          <strong>Catalog and inquiry mode</strong>
          <p>WooCommerce is documented as product catalog and inquiry management rather than direct checkout.</p>
        </div>
      )}

      {understanding.contentModel?.length > 0 && (
        <article className="sr-panel">
          <header className="sr-panel-head">
            <div>
              <h3>Detected content model</h3>
              <p>Post types, taxonomies, and managed areas discovered inside WordPress</p>
            </div>
            <span className="sr-meta-count">
              {understanding.contentModel.length} area{understanding.contentModel.length === 1 ? "" : "s"}
            </span>
          </header>

          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th>Management area</th>
                  <th className="is-num">Records</th>
                  <th>Examples</th>
                </tr>
              </thead>
              <tbody>
                {understanding.contentModel.map((model) => (
                  <tr key={model.resourceType}>
                    <td>
                      <strong>{model.managementArea}</strong>
                      <code className="sr-sub-code">{model.resourceType}</code>
                    </td>
                    <td className="is-num sr-tabular">{model.count}</td>
                    <td className="sr-muted-cell">
                      {model.examples.length > 0 ? model.examples.slice(0, 3).join(" · ") : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}

      {understanding.commerceSignals && (
        <article className="sr-panel sr-cta-panel">
          <div className="sr-cta-panel-row">
            <span className="sr-ledger-label">Observed public CTAs</span>
            {observedCtas.length > 0 ? (
              <div className="sr-inline-list">
                {observedCtas.slice(0, 8).map((cta, idx) => (
                  <span key={`${cta}-${idx}`} className="sr-flat-tag">
                    {cta}
                  </span>
                ))}
              </div>
            ) : (
              <span className="sr-muted-cell">No public commerce CTAs captured</span>
            )}
          </div>
        </article>
      )}

      {understanding.workflows?.length > 0 && (
        <div className="sr-section-block">
          <div className="sr-subhead-row">
            <h3>Documented workflows</h3>
            <span className="sr-meta-count">
              {understanding.workflows.length} workflow{understanding.workflows.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="sr-workflow-grid">
            {understanding.workflows.map((workflow) => {
              const isRoutine = workflow.riskLevel === "routine";
              return (
                <article key={workflow.key} className="sr-workflow-card">
                  <div className="sr-workflow-top">
                    <h4>{workflow.title}</h4>
                    <span className={`sr-status-bar ${isRoutine ? "is-ok" : "is-err"}`}>
                      {formatLabel(workflow.riskLevel)}
                    </span>
                  </div>
                  <p className="sr-workflow-purpose">{workflow.purpose}</p>
                  {workflow.managementAdvice.length > 0 && (
                    <ul className="sr-workflow-list">
                      {workflow.managementAdvice.map((advice) => (
                        <li key={advice}>{advice}</li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
