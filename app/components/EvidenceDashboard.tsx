"use client";

import { useState, useMemo } from "react";
import Image from "next/image";
import { marked } from "marked";
import type { ScanSnapshot } from "@/lib/scans/types";
import RecapturePanel from "./RecapturePanel";

interface Props {
  snapshot: ScanSnapshot;
  session: { scanId: string; accessToken: string };
  onReset: () => void;
  onSnapshotUpdate?: (snapshot: ScanSnapshot) => void;
}

export default function EvidenceDashboard({ snapshot, session, onReset, onSnapshotUpdate }: Props) {
  const [activeTab, setActiveTab] = useState<"guidebook" | "understanding" | "screens" | "plan" | "links" | "fix">("guidebook");
  const [copied, setCopied] = useState(false);
  const [resynthesizing, setResynthesizing] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const guidebook = snapshot.guidebook;
  const markdownText = guidebook?.markdown || "";
  const understanding = snapshot.understanding?.siteName ? snapshot.understanding : null;

  const htmlContent = useMemo(() => {
    if (!markdownText) return "";
    try {
      return marked.parse(markdownText, { async: false }) as string;
    } catch {
      return "<p>Error rendering markdown content.</p>";
    }
  }, [markdownText]);

  const qualityReview = useMemo(() => {
    const screenshots = snapshot.screens.length;
    const planSteps = snapshot.plan?.sections.flatMap((section) => section.steps).length || guidebook?.stepsCount || 0;
    const capturedRatio = planSteps > 0 ? screenshots / planSteps : 0;
    const hasUnderstanding = Boolean(understanding);
    const hasScreenshots = screenshots > 0;
    const hasGuidebook = Boolean(guidebook?.markdown);
    const hasEnoughScreenshots = planSteps === 0 ? hasScreenshots : capturedRatio >= 0.7;
    const hasWeakEvidence = snapshot.screens.some((screen) =>
      /loading|blank|untitled|error/i.test(`${screen.title} ${screen.screenType}`)
    );
    // Entry-path coverage: Section 6 teaches dashboard → live site →
    // Elementor, so its figures must exist or the handover misleads.
    const needsElementorEntry =
      /elementor/i.test((snapshot.detectedComponents || []).join(" ")) ||
      /edit with elementor/i.test(markdownText);
    // The entry-path figures are the top admin bar (whose caption names the
    // Visit Site shortcut) and the live-page Elementor shortcut. In
    // JavaScript `[^]]` means "any character", so the class is `[^\]]`.
    const hasVisitSiteFigure = /!\[Figure[^\]]*(visit site|top admin toolbar)/i.test(markdownText);
    const hasTopBarElementorFigure =
      /!\[Figure[^\]]*edit with elementor[^\]]*shortcut/i.test(markdownText);
    const hasEntryFigures = hasVisitSiteFigure && (!needsElementorEntry || hasTopBarElementorFigure);
    const score = [
      hasGuidebook,
      hasScreenshots,
      hasUnderstanding,
      hasEnoughScreenshots,
      !hasWeakEvidence,
      hasEntryFigures,
    ].filter(Boolean).length;

    return {
      score,
      label: score >= 6 ? "Client-ready" : score >= 4 ? "Needs review" : "Draft only",
      checks: [
        { label: "Guidebook text generated", pass: hasGuidebook },
        { label: "Screenshots embedded", pass: hasScreenshots },
        { label: "Site-specific understanding available", pass: hasUnderstanding },
        { label: "Most planned workflows captured", pass: hasEnoughScreenshots },
        { label: "No obvious blank/loading evidence titles", pass: !hasWeakEvidence },
        { label: "Entry-path figures present (Visit Site + Elementor shortcut)", pass: hasEntryFigures },
      ],
    };
  }, [guidebook, snapshot.plan, snapshot.screens, snapshot.detectedComponents, understanding, markdownText]);

  const handleCopyMarkdown = () => {
    if (!guidebook?.markdown) return;
    navigator.clipboard.writeText(guidebook.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    if (!guidebook?.markdown) return;
    const blob = new Blob([guidebook.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    const safeDomain = snapshot.siteUrl.replace(/https?:\/\//, "").replace(/[^a-zA-Z0-9]/g, "-");
    anchor.download = `user-guidebook-${safeDomain}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const downloadManifest = async () => {
    const response = await fetch(`/api/scans/${session.scanId}/manifest`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    if (!response.ok) return;
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `scan-${session.scanId}-manifest.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleResynthesize = async () => {
    setResynthesizing(true);
    setToastMessage(null);
    const startT = performance.now();
    try {
      const response = await fetch(`/api/scans/${session.scanId}/resynthesize`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to regenerate");
      const elapsed = ((performance.now() - startT) / 1000).toFixed(1);
      setToastMessage({ type: "success", text: `✨ Guidebook re-generated in ${elapsed}s from cached evidence!` });
      if (onSnapshotUpdate && data.snapshot) {
        onSnapshotUpdate(data.snapshot);
      }
    } catch (err) {
      setToastMessage({ type: "error", text: `❌ ${err instanceof Error ? err.message : "Regeneration failed"}` });
    } finally {
      setResynthesizing(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  return (
    <div className="evidence-dashboard" style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gap: 24 }}>
      {/* Top Banner */}
      <section className="glass-card result-header" style={{ padding: "24px 32px" }}>
        <div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "8px" }}>
            <span className={`badge ${snapshot.status === "completed" ? "badge-emerald" : "badge-pink"}`}>
              {snapshot.status === "completed"
                ? "✅ Guidebook Ready"
                : snapshot.status === "partial"
                  ? "⚠️ Incomplete — re-capture the missing figures"
                  : snapshot.status}
            </span>
            {guidebook && <span className="badge badge-indigo">{guidebook.stepsCount} Steps Documented</span>}
            {guidebook && <span className="badge badge-pink">{guidebook.readTimeMinutes} Min Read</span>}
          </div>
          {snapshot.status === "partial" && snapshot.error?.message && (
            <div
              style={{
                marginTop: "10px",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "0.85rem",
                color: "#fecaca",
                background: "rgba(239, 68, 68, 0.12)",
                border: "1px solid rgba(239, 68, 68, 0.35)",
              }}
            >
              <strong>This guidebook is not ready for handover yet.</strong> {snapshot.error.message}{" "}
              Re-shoot the missing figures below, then the guide rebuilds itself.
            </div>
          )}
          <h1 style={{ fontSize: "1.8rem", fontWeight: "700" }}>{guidebook?.title || snapshot.title || "WordPress User Guidebook"}</h1>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>
            Target: <a href={snapshot.siteUrl} target="_blank" rel="noreferrer" style={{ color: "#38bdf8", textDecoration: "underline" }}>{snapshot.siteUrl}</a>
          </p>
          {snapshot.prompt && (
            <p style={{ marginTop: "10px", fontSize: "0.85rem", color: "#a5b4fc", background: "rgba(99, 102, 241, 0.1)", padding: "6px 12px", borderRadius: "6px" }}>
              <strong>Prompt:</strong> &ldquo;{snapshot.prompt}&rdquo;
            </p>
          )}
          {toastMessage && (
            <div
              style={{
                marginTop: "12px",
                padding: "8px 14px",
                borderRadius: "8px",
                fontSize: "0.88rem",
                fontWeight: "600",
                background: toastMessage.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                color: toastMessage.type === "success" ? "#34d399" : "#f87171",
                border: `1px solid ${toastMessage.type === "success" ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              {toastMessage.text}
            </div>
          )}
        </div>
        <div className="result-actions" style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          {guidebook && (
            <>
              <button
                className="btn-primary"
                onClick={() => window.print()}
                style={{ background: "linear-gradient(135deg, #059669 0%, #10b981 100%)" }}
                title="Print or Save as PDF matching Shinjiru Handbook format"
              >
                🖨️ Print / Save as PDF
              </button>
              <button
                className="btn-secondary"
                onClick={handleResynthesize}
                disabled={resynthesizing}
                style={{
                  background: "rgba(99, 102, 241, 0.15)",
                  borderColor: "rgba(99, 102, 241, 0.4)",
                  color: "#a5b4fc",
                }}
                title="Instantly re-generate guidebook using cached screenshot evidence"
              >
                {resynthesizing ? "⏳ Re-Generating (1-2s)..." : "🔄 Re-Generate (Fast)"}
              </button>
              <button className="btn-secondary" onClick={handleCopyMarkdown}>
                {copied ? "✅ Copied" : "📋 Copy Markdown"}
              </button>
              <button className="btn-secondary" onClick={handleDownloadMarkdown}>
                📥 Download .MD
              </button>
            </>
          )}
          <button className="btn-secondary" onClick={downloadManifest}>
            Download Manifest
          </button>
          <button className="btn-secondary" onClick={onReset}>
            New Guidebook
          </button>
        </div>
      </section>

      {snapshot.error && (
        <div className="error-banner">
          <strong>{snapshot.error.code}:</strong> {snapshot.error.message}
        </div>
      )}

      {/* Tabs Navigation */}
      <div style={{ display: "flex", gap: "10px", borderBottom: "1px solid rgba(255, 255, 255, 0.1)", paddingBottom: "12px" }}>
        <button
          className={activeTab === "guidebook" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("guidebook")}
          style={{ padding: "8px 20px" }}
        >
          📖 Interactive Guidebook
        </button>
        <button
          className={activeTab === "screens" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("screens")}
          style={{ padding: "8px 20px" }}
        >
          📸 Annotated Screenshots ({snapshot.screens.length})
        </button>
        {snapshot.plan && (
          <button
            className={activeTab === "plan" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("plan")}
            style={{ padding: "8px 20px" }}
          >
            🧠 AI Action Plan
          </button>
        )}
        {understanding && (
          <button
            className={activeTab === "understanding" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("understanding")}
            style={{ padding: "8px 20px" }}
          >
            System Understanding
          </button>
        )}
        <button
          className={activeTab === "links" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("links")}
          style={{ padding: "8px 20px" }}
        >
          🛡️ Safety Log
        </button>
        <button
          className={activeTab === "fix" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("fix")}
          style={{ padding: "8px 20px" }}
        >
          🔧 Fix Missing Figures
        </button>
      </div>

      {/* Tab 1: Rendered Guidebook */}
      {activeTab === "guidebook" && (
        <div>
          {guidebook ? (
            <article className="guidebook-document">
              <section className="guidebook-cover">
                <div>
                  <p className="document-kicker">Website Operations Handbook</p>
                  <h1>{guidebook.title}</h1>
                  <p>{guidebook.summary}</p>
                </div>
                <dl>
                  <div>
                    <dt>Prepared For</dt>
                    <dd>{snapshot.title || new URL(snapshot.siteUrl).hostname}</dd>
                  </div>
                  <div>
                    <dt>Website</dt>
                    <dd>{snapshot.siteUrl}</dd>
                  </div>
                  <div>
                    <dt>Generated</dt>
                    <dd>{new Date(snapshot.completedAt || snapshot.createdAt).toLocaleDateString()}</dd>
                  </div>
                  <div>
                    <dt>Evidence</dt>
                    <dd>{snapshot.screens.length} screenshots / {guidebook.stepsCount} documented steps</dd>
                  </div>
                </dl>
              </section>

              <section className="guidebook-quality-panel">
                <div>
                  <p className="document-kicker">Delivery Quality Review</p>
                  <h2>{qualityReview.label} ({qualityReview.score}/{qualityReview.checks.length})</h2>
                  <p>
                    This checklist highlights whether the scan has enough evidence for a client handover.
                    Items marked for review should be re-scanned or manually checked before final delivery.
                  </p>
                </div>
                <div className="quality-check-grid">
                  {qualityReview.checks.map((check) => (
                    <div className={check.pass ? "quality-check pass" : "quality-check fail"} key={check.label}>
                      <span>{check.pass ? "Pass" : "Review"}</span>
                      <strong>{check.label}</strong>
                    </div>
                  ))}
                </div>
              </section>

              <div
                className="guidebook-markdown"
                dangerouslySetInnerHTML={{ __html: htmlContent }}
              />
            </article>
          ) : (
            <div className="glass-card empty-state" style={{ padding: "40px", textAlign: "center" }}>
              <p>No synthesized guidebook content available for this scan.</p>
            </div>
          )}
        </div>
      )}

      {activeTab === "understanding" && understanding && (
        <section className="glass-card" style={{ padding: "32px" }}>
          <h2 style={{ marginBottom: "8px" }}>AI System Understanding</h2>
          <p style={{ color: "var(--text-secondary)", marginBottom: "18px" }}>{understanding.workflowSummary}</p>
          <div style={{ display: "grid", gap: "14px", marginBottom: "22px" }}>
            <div><strong>Business type:</strong> {understanding.businessType}</div>
            <div><strong>Commerce mode:</strong> {understanding.commerceMode.replace(/_/g, " ")}</div>
            <div><strong>Representative screenshots:</strong> {understanding.deduplication.representativeScreenshots} of {understanding.deduplication.inputScreenshots}</div>
          </div>
          {understanding.commerceMode === "catalog_inquiry" && (
            <div className="warning-banner" style={{ marginBottom: "22px" }}>
              WooCommerce is being treated as catalog/inquiry management, not direct checkout selling.
            </div>
          )}
          {understanding.contentModel?.length > 0 && (
            <div style={{ marginBottom: "22px" }}>
              <h3 style={{ color: "#f8fafc", fontSize: "1.05rem", marginBottom: 10 }}>Detected Content Model</h3>
              <div style={{ display: "grid", gap: 8 }}>
                {understanding.contentModel.map((model) => (
                  <div key={model.resourceType} style={{ color: "var(--text-secondary)" }}>
                    <strong>{model.managementArea}:</strong> {model.count} record{model.count === 1 ? "" : "s"}
                    {model.examples.length ? ` — examples: ${model.examples.slice(0, 3).join(", ")}` : ""}
                  </div>
                ))}
              </div>
            </div>
          )}
          {understanding.commerceSignals && (
            <div style={{ marginBottom: "22px", color: "var(--text-secondary)" }}>
              <strong>Observed CTAs:</strong> {understanding.commerceSignals.observedCtas.length ? understanding.commerceSignals.observedCtas.slice(0, 8).join(", ") : "No public commerce CTAs captured"}
            </div>
          )}
          <div style={{ display: "grid", gap: "14px" }}>
            {understanding.workflows.map((workflow) => (
              <article key={workflow.key} style={{ background: "rgba(30, 41, 59, 0.45)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, padding: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                  <h3 style={{ color: "#f8fafc", fontSize: "1.05rem" }}>{workflow.title}</h3>
                  <span className={workflow.riskLevel === "routine" ? "badge badge-emerald" : "badge badge-pink"}>{workflow.riskLevel.replace(/_/g, " ")}</span>
                </div>
                <p style={{ color: "var(--text-secondary)", marginTop: 8 }}>{workflow.purpose}</p>
                {workflow.managementAdvice.length > 0 && (
                  <ul style={{ color: "var(--text-muted)", marginTop: 10, paddingLeft: 20 }}>
                    {workflow.managementAdvice.map((advice) => <li key={advice}>{advice}</li>)}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Tab 2: Screenshots Gallery */}
      {activeTab === "screens" && (
        <section>
          <div className="section-heading" style={{ marginBottom: "16px" }}>
            <div>
              <h2>Annotated Visual Evidence</h2>
              <p>Screenshots captured with red UI highlight boxes and step badges.</p>
            </div>
          </div>
          {snapshot.screens.length ? (
            <div className="evidence-grid">
              {snapshot.screens.map((screen) => (
                <article className="glass-card evidence-card" key={screen.id}>
                  {screen.screenshotUrl ? (
                    <Image
                      src={screen.screenshotUrl}
                      alt={`${screen.title} evidence`}
                      width={720}
                      height={450}
                      unoptimized
                      style={{ borderRadius: "8px 8px 0 0", width: "100%", height: "auto" }}
                    />
                  ) : (
                    <div className="image-placeholder">No preview</div>
                  )}
                  <div className="evidence-copy" style={{ padding: "16px" }}>
                    <div style={{ display: "flex", gap: "6px", marginBottom: "8px" }}>
                      <span className="badge badge-indigo">{screen.adapter}</span>
                      <span className="badge badge-emerald">{screen.screenType}</span>
                    </div>
                    <h3 style={{ fontSize: "1.1rem", marginBottom: "4px" }}>{screen.title}</h3>
                    {screen.fullPageScreenshotUrl && (
                      <a href={screen.fullPageScreenshotUrl} target="_blank" rel="noreferrer" style={{ color: "#38bdf8", fontSize: "0.85rem" }}>
                        Open full-page screenshot ↗
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="glass-card empty-state">No screenshots were captured.</div>
          )}
        </section>
      )}

      {/* Tab 3: AI Action Plan */}
      {activeTab === "plan" && snapshot.plan && (
        <section className="glass-card" style={{ padding: "32px" }}>
          <h2 style={{ marginBottom: "8px" }}>AI Action Plan & Playwright Sequence</h2>
          <p style={{ color: "var(--text-secondary)", marginBottom: "24px" }}>{snapshot.plan.summary}</p>
          <div style={{ display: "grid", gap: "24px" }}>
            {snapshot.plan.sections.map((section, secIdx) => (
              <div key={secIdx} style={{ background: "rgba(30, 41, 59, 0.4)", padding: "20px", borderRadius: "10px" }}>
                <h3 style={{ color: "#38bdf8", fontSize: "1.2rem", marginBottom: "6px" }}>{section.title}</h3>
                {section.description && <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "16px" }}>{section.description}</p>}
                <div style={{ display: "grid", gap: "10px" }}>
                  {section.steps.map((step) => (
                    <div
                      key={step.id}
                      style={{
                        padding: "12px 16px",
                        background: "rgba(15, 23, 42, 0.6)",
                        borderRadius: "8px",
                        border: "1px solid rgba(255, 255, 255, 0.05)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong style={{ color: "#f8fafc" }}>Step {step.stepNumber}: {step.title}</strong>
                        <span className="badge badge-emerald">{step.action}</span>
                      </div>
                      <p style={{ fontSize: "0.9rem", color: "var(--text-secondary)", marginTop: "4px" }}>{step.instruction}</p>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "8px", fontFamily: "monospace" }}>
                        URL: {step.urlPath} | Highlight: {step.highlightSelectors.join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tab: Fix Missing Figures (single-step recapture) */}
      {activeTab === "fix" && (
        <section className="glass-card" style={{ padding: "32px" }}>
          <h2 style={{ marginBottom: "8px" }}>Fix Missing Figures</h2>
          <p style={{ color: "var(--text-secondary)", marginBottom: "24px" }}>
            Re-capture one figure at a time without re-running the whole scan. The guide rebuilds itself when the new screenshot lands.
          </p>
          <RecapturePanel
            scanId={session.scanId}
            accessToken={session.accessToken}
            plan={snapshot.plan}
            screens={snapshot.screens}
            onRefreshed={async () => {
              const res = await fetch(`/api/scans/${session.scanId}`, {
                headers: { Authorization: `Bearer ${session.accessToken}` },
              });
              if (!res.ok) return;
              const data = await res.json().catch(() => null);
              const snap = data?.snapshot || data;
              if (snap && onSnapshotUpdate) onSnapshotUpdate(snap);
            }}
          />
        </section>
      )}

      {/* Tab 4: Safety Links */}
      {activeTab === "links" && (
        <section className="glass-card link-panel" style={{ padding: "24px" }}>
          <div className="section-heading">
            <div>
              <h2>Link Safety & Guard Logs</h2>
              <p>All browser actions and link navigations inspected and verified safe.</p>
            </div>
          </div>
          <div className="link-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Result</th>
                  <th>Scope</th>
                  <th>Target</th>
                  <th>Details / Reason</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.recentLinks.map((link) => (
                  <tr key={link.id}>
                    <td>
                      {link.skipReason
                        ? "🛡️ Blocked"
                        : link.ok === true
                        ? `✓ ${link.statusCode || "OK"}`
                        : `✕ ${link.statusCode || "Failed"}`}
                    </td>
                    <td>{link.scope}</td>
                    <td title={link.targetUrl}>{link.targetUrl}</td>
                    <td>{link.skipReason || link.error || "Safe navigation"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="retention-note" style={{ textAlign: "center", color: "var(--text-muted)", fontSize: "0.8rem" }}>
        Evidence is securely stored for 30 days. Temporary WordPress credentials are wiped immediately after scan completion.
      </p>
    </div>
  );
}
