"use client";

import { useEffect, useState, useMemo } from "react";
import Image from "next/image";
import { marked } from "marked";
import type { ScanSnapshot } from "@/lib/scans/types";
import { cleanPublicWebsiteUrl } from "@/lib/scans/display-helpers";
import RecapturePanel from "./RecapturePanel";

interface Props {
  snapshot: ScanSnapshot;
  session: { scanId: string };
  onReset: () => void;
  onSnapshotUpdate?: (snapshot: ScanSnapshot) => void;
}


interface ParsedMissingItem {
  section?: string;
  stepNumber?: string;
  title: string;
  stepId?: string;
  reason?: string;
}

interface ParsedError {
  headline: string;
  code: string;
  items: ParsedMissingItem[];
  moreCount: number;
}

function parseErrorMessage(code: string, message: string): ParsedError {
  if (!message) return { headline: "An error occurred", code, items: [], moreCount: 0 };

  const missingIdx = message.indexOf("Missing:");
  if (missingIdx !== -1) {
    const headline = message.slice(0, missingIdx).trim().replace(/\.$/, "");
    let missingPart = message.slice(missingIdx + "Missing:".length).trim().replace(/\.$/, "");

    let moreCount = 0;
    const moreMatch = missingPart.match(/;?\s*(?:and\s+)?(\d+)\s+more$/i);
    if (moreMatch && moreMatch.index !== undefined) {
      moreCount = parseInt(moreMatch[1], 10);
      missingPart = missingPart.slice(0, moreMatch.index).trim().replace(/;$/, "");
    }

    const rawItems = missingPart.split(/;\s*(?=\d+\.|\w+#\d+)/).map((s) => s.trim()).filter(Boolean);
    const items: ParsedMissingItem[] = [];

    for (const raw of rawItems) {
      const dashIdx = raw.indexOf(" — ");
      let header = raw;
      let reason = "";
      if (dashIdx !== -1) {
        header = raw.slice(0, dashIdx).trim();
        reason = raw.slice(dashIdx + 3).trim();
      }

      const stepMatch = header.match(/#(\d+)/);
      const stepNumber = stepMatch ? stepMatch[1] : undefined;

      const idMatch = header.match(/\(([^)]+)\)$/);
      const stepId = idMatch ? idMatch[1] : undefined;

      let section = "";
      let title = header;
      if (stepMatch && stepMatch.index !== undefined) {
        section = header.slice(0, stepMatch.index).trim();
        let afterStep = header.slice(stepMatch.index + stepMatch[0].length).trim();
        if (idMatch) {
          afterStep = afterStep.replace(/\s*\([^)]+\)$/, "").trim();
        }
        title = afterStep || header;
      }

      items.push({ section, stepNumber, title, stepId, reason });
    }

    return { headline, code, items, moreCount };
  }

  return { headline: message, code, items: [], moreCount: 0 };
}

export default function EvidenceDashboard({ snapshot, session, onReset, onSnapshotUpdate }: Props) {
  const [activeTab, setActiveTab] = useState<"guidebook" | "understanding" | "screens" | "plan" | "links" | "fix">("guidebook");
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [resynthesizing, setResynthesizing] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const parsedError = useMemo(
    () => (snapshot.error ? parseErrorMessage(snapshot.error.code, snapshot.error.message) : null),
    [snapshot.error]
  );

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 300);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const guidebook = snapshot.guidebook;
  const markdownText = guidebook?.markdown || "";
  const understanding = snapshot.understanding?.siteName ? snapshot.understanding : null;
  const siteName = new URL(snapshot.siteUrl).hostname.replace(/^www\./, "");
  const publicWebsite = cleanPublicWebsiteUrl(snapshot.siteUrl);
  const formattedDate = new Intl.DateTimeFormat("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(snapshot.completedAt || snapshot.createdAt));

  const handbookMarkdown = useMemo(() => {
    const chapterStart = markdownText.search(/^##\s+1(?:\.|\s)/m);
    return chapterStart >= 0 ? markdownText.slice(chapterStart) : markdownText;
  }, [markdownText]);

  const htmlContent = useMemo(() => {
    if (!handbookMarkdown) return "";
    try {
      const escapeAttr = (value: string) =>
        value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] || ch);
      const renderer = new marked.Renderer();
      renderer.html = () => "";
      renderer.link = ({ href, title, tokens }) => {
        const text = renderer.parser.parseInline(tokens);
        const safeHref = href.startsWith("#") || /^https?:\/\//i.test(href) ? escapeAttr(href) : "#";
        const safeTitle = title ? ` title="${escapeAttr(title)}"` : "";
        return `<a href="${safeHref}"${safeTitle} rel="noopener noreferrer">${text}</a>`;
      };
      renderer.image = ({ href, text }) => {
        const safeSrc =
          href.startsWith("/api/scans/") || /^data:image\/(?:png|jpeg|webp);base64,/i.test(href)
            ? escapeAttr(href)
            : "";
        if (!safeSrc) return "";
        return `<img src="${safeSrc}" alt="${escapeAttr(text || "Guidebook screenshot")}">`;
      };
      let chapterIndex = 0;
      return (marked.parse(handbookMarkdown, { async: false, renderer }) as string).replace(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/g, (_heading, content) => {
        chapterIndex += 1;
        return `<h2 id="chapter-${chapterIndex}">${content}</h2>`;
      });
    } catch {
      return "<p>Error rendering markdown content.</p>";
    }
  }, [handbookMarkdown]);

  const tableOfContents = useMemo(() => handbookMarkdown.split("\n").flatMap((line) => {
    const match = /^##\s+(.+)$/.exec(line.trim());
    return match ? [{ title: match[1].replace(/[*_`]/g, "") }] : [];
  }), [handbookMarkdown]);
  const [chapterPages, setChapterPages] = useState<number[]>([]);

  useEffect(() => {
    const updateChapterPages = () => {
      const printablePageHeight = 259 * (96 / 25.4);
      const headings = Array.from(document.querySelectorAll<HTMLElement>(".guidebook-markdown > h2[id^='chapter-']"));
      setChapterPages(headings.map((heading) => 4 + Math.floor(heading.offsetTop / printablePageHeight)));
    };
    updateChapterPages();
    window.addEventListener("beforeprint", updateChapterPages);
    window.addEventListener("resize", updateChapterPages);
    return () => {
      window.removeEventListener("beforeprint", updateChapterPages);
      window.removeEventListener("resize", updateChapterPages);
    };
  }, [htmlContent]);

  const handleGeneratePdf = async () => {
    setGeneratingPdf(true);
    setToastMessage(null);
    try {
      const response = await fetch(`/api/scans/${session.scanId}/pdf`, {
        method: "POST",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "PDF generation failed");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const fileName = disposition.match(/filename="([^"]+)"/)?.[1] || "guidebook.pdf";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      setToastMessage({ type: "success", text: "Print-ready PDF generated." });
    } catch (error) {
      setToastMessage({ type: "error", text: error instanceof Error ? error.message : "PDF generation failed" });
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleResynthesize = async () => {
    setResynthesizing(true);
    setToastMessage(null);
    const startT = performance.now();
    try {
      const response = await fetch(`/api/scans/${session.scanId}/resynthesize`, {
        method: "POST",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to regenerate");
      const elapsed = ((performance.now() - startT) / 1000).toFixed(1);
      setToastMessage({ type: "success", text: `Guidebook regenerated in ${elapsed}s from cached evidence.` });
      if (onSnapshotUpdate && data.snapshot) {
        onSnapshotUpdate(data.snapshot);
      }
    } catch (err) {
      setToastMessage({ type: "error", text: err instanceof Error ? err.message : "Regeneration failed" });
    } finally {
      setResynthesizing(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  return (
    <div className="evidence-dashboard">
      <section className="result-header">
        <div className="result-heading">
          <div className={`result-state ${snapshot.status === "completed" ? "complete" : "partial"}`}>
            <span aria-hidden="true" />
            {snapshot.status === "completed" ? "Ready for handover" : snapshot.status === "partial" ? "Review required" : snapshot.status.replaceAll("_", " ")}
          </div>
          <h1>{guidebook?.title || snapshot.title || "WordPress User Guidebook"}</h1>
          <a className="result-site" href={snapshot.siteUrl} target="_blank" rel="noreferrer">{snapshot.siteUrl}</a>
          {guidebook && <p className="result-summary">{guidebook.stepsCount} documented steps · {guidebook.readTimeMinutes} minute read · {snapshot.screens.length} screenshots</p>}
        </div>
        <div className="result-actions">
          {guidebook && (
            <>
              <button className="result-primary-action" onClick={handleGeneratePdf} disabled={generatingPdf}>
                {generatingPdf ? "Generating PDF…" : "Generate PDF"}
              </button>
              <button onClick={handleResynthesize} disabled={resynthesizing}>{resynthesizing ? "Regenerating…" : "Regenerate"}</button>
            </>
          )}
          <button onClick={onReset}>New guidebook</button>
        </div>
      </section>

      {snapshot.status === "partial" && snapshot.error?.message && (
        <div className="result-review-note">
          <div className="result-review-note-header">
            <div className="result-review-note-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <div className="result-review-note-text">
              <strong>Some figures need attention</strong>
              <p>
                {parsedError?.headline
                  ? `${parsedError.headline}. The guidebook is ready to view, but missing screenshots should be recaptured before final handover.`
                  : "The guidebook remains available, but it should not be handed over until the missing screenshots are recaptured."}
              </p>
            </div>
            <button type="button" className="result-review-btn" onClick={() => setActiveTab("fix")}>
              Review missing figures{parsedError?.items?.length ? ` (${parsedError.items.length + (parsedError.moreCount || 0)})` : ""}
            </button>
          </div>

          <details className="result-review-details">
            <summary className="result-review-summary">
              <span>View missing figures breakdown</span>
              {parsedError?.items?.length ? (
                <span className="review-count-pill">
                  {parsedError.items.length + (parsedError.moreCount || 0)} items
                </span>
              ) : null}
            </summary>

            <div className="result-review-breakdown">
              {parsedError?.items && parsedError.items.length > 0 ? (
                <div className="error-items-grid">
                  {parsedError.items.map((item, idx) => (
                    <div key={idx} className="error-item-card">
                      <div className="error-item-meta">
                        {item.stepNumber ? <span className="error-step-pill">Step #{item.stepNumber}</span> : null}
                        {item.section ? <span className="error-section-name">{item.section}</span> : null}
                      </div>
                      <div className="error-item-title-row">
                        <strong className="error-item-title">{item.title}</strong>
                        {item.stepId ? <code className="error-item-id">({item.stepId})</code> : null}
                      </div>
                      {item.reason && <p className="error-item-reason">{item.reason}</p>}
                    </div>
                  ))}
                  {parsedError.moreCount > 0 ? (
                    <div className="error-more-card">
                      <span>+ {parsedError.moreCount} additional figures need attention.</span>
                      <button type="button" onClick={() => setActiveTab("fix")}>
                        Open Missing figures tab to view &amp; recapture all →
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <pre className="error-raw-dump">{snapshot.error.message}</pre>
              )}
            </div>
          </details>
        </div>
      )}

      {toastMessage && <div className={`result-toast ${toastMessage.type}`} role="status">{toastMessage.text}</div>}

      {snapshot.error && snapshot.status !== "partial" && (
        <div className="error-banner">
          <div className="error-banner-header">
            <div className="error-banner-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div className="error-banner-meta">
              <span className="error-code-badge">{snapshot.error.code}</span>
              <strong className="error-banner-title">{parsedError?.headline || snapshot.error.code.replace(/_/g, " ")}</strong>
            </div>
          </div>
          {parsedError?.items && parsedError.items.length > 0 ? (
            <div className="error-items-grid">
              {parsedError.items.map((item, idx) => (
                <div key={idx} className="error-item-card">
                  <div className="error-item-meta">
                    {item.stepNumber ? <span className="error-step-pill">Step #{item.stepNumber}</span> : null}
                    {item.section ? <span className="error-section-name">{item.section}</span> : null}
                  </div>
                  <strong className="error-item-title">{item.title}</strong>
                  {item.reason && <p className="error-item-reason">{item.reason}</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="error-banner-body">{snapshot.error.message}</p>
          )}
        </div>
      )}

      <nav className="result-tabs" aria-label="Guidebook views">
        <button
          className={activeTab === "guidebook" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("guidebook")}
        >
          Guidebook
        </button>
        <button
          className={activeTab === "screens" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("screens")}
        >
          Screenshots <span>{snapshot.screens.length}</span>
        </button>
        {snapshot.plan && (
          <button
            className={activeTab === "plan" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("plan")}
          >
            Capture plan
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
        >
          Safety log
        </button>
        {snapshot.status === "partial" && (
          <button
            className={activeTab === "fix" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("fix")}
          >
            Missing figures
          </button>
        )}
      </nav>

      {/* Tab 1: Rendered Guidebook */}
      {activeTab === "guidebook" && (
        <div>
          {guidebook ? (
            <article className="guidebook-document">
              <section className="book-cover" aria-label="Guidebook cover">
                <Image src="/brand/shinjiru-guidebook-cover.jpg" alt="Shinjiru guidebook cover" width={1536} height={2732} priority />
              </section>

              <section className="book-colophon" aria-labelledby="book-for-title">
                <div className="book-colophon-intro">
                  <span className="book-colophon-accent" aria-hidden="true" />
                  <p className="book-colophon-kicker">Website Guidebook</p>
                  <h2 id="book-for-title">WordPress<br />Website Manual</h2>
                  <p>A practical guide to managing {siteName}.</p>
                </div>
                <div className="book-colophon-footer">
                  <dl>
                    <div><dt>Website</dt><dd>{publicWebsite}</dd></div>
                    <div><dt>Prepared by</dt><dd>Shinjiru Technology Sdn Bhd</dd></div>
                    <div><dt>Updated</dt><dd>{formattedDate}</dd></div>
                  </dl>
                  <Image className="book-colophon-logo" src="/brand/shinjiru-logo.png" alt="Shinjiru" width={812} height={358} />
                </div>
              </section>

              <section className="book-contents" aria-labelledby="contents-title">
                <div>
                  <p>Guidebook</p>
                  <h2 id="contents-title">Contents</h2>
                  <span>{tableOfContents.length} chapters</span>
                </div>
                <ol>
                  {tableOfContents.map((item, index) => (
                    <li key={`${item.title}-${index}`}>
                      <a href={`#chapter-${index + 1}`}>
                        <strong>{item.title}</strong>
                        <span aria-label={`Page ${chapterPages[index] || index + 4}`}>{chapterPages[index] || index + 4}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              </section>

              <div
                className="guidebook-markdown"
                dangerouslySetInnerHTML={{ __html: htmlContent }}
              />

              <div className="guidebook-footer-actions">
                <div className="guidebook-footer-info">
                  <span className="guidebook-footer-badge">End of guidebook</span>
                  <span className="guidebook-footer-count">
                    {guidebook.stepsCount} documented steps · {snapshot.screens.length} screenshots
                  </span>
                </div>
                <button
                  type="button"
                  className="guidebook-back-to-top-inline"
                  onClick={scrollToTop}
                  aria-label="Back to top"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 19V5M5 12l7-7 7 7" />
                  </svg>
                  <span>Back to top</span>
                </button>
              </div>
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
        <section className="glass-card plan-panel">
          <h2>Capture plan</h2>
          <p className="plan-summary">{snapshot.plan.summary}</p>
          <div className="plan-sections">
            {snapshot.plan.sections.map((section, secIdx) => (
              <div key={secIdx} className="plan-section">
                <h3>{section.title}</h3>
                {section.description && <p>{section.description}</p>}
                <div className="plan-steps">
                  {section.steps.map((step) => (
                    <div key={step.id} className="plan-step">
                      <div className="plan-step-head">
                        <strong><span>{String(step.stepNumber).padStart(2, "0")}</span>{step.title}</strong>
                        <span className="badge badge-emerald">{step.action}</span>
                      </div>
                      <p>{step.instruction}</p>
                      <div className="plan-step-meta">
                        {step.urlPath}<span aria-hidden="true">·</span>{step.highlightSelectors.join(", ") || "No selector"}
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
            plan={snapshot.plan}
            screens={snapshot.screens}
            onRefreshed={async () => {
              const res = await fetch(`/api/scans/${session.scanId}`);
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
                        ? "Blocked"
                        : link.ok === true
                        ? `Passed ${link.statusCode || "OK"}`
                        : `Failed ${link.statusCode || ""}`.trim()}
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

      {showBackToTop && (
        <button
          type="button"
          className="back-to-top-btn"
          onClick={scrollToTop}
          aria-label="Back to top"
          title="Scroll back to top"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
          <span>Back to top</span>
        </button>
      )}
    </div>
  );
}
