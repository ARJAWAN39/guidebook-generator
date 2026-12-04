"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ScanReportProvider } from "./ScanReportContext";
import { parseScanErrorMessage } from "@/lib/scans/snapshot-helpers";
import type { ScanSnapshot } from "@/lib/scans/types";

export default function ScanReportShell({
  initialSnapshot,
  canViewDiagnostics = false,
  children,
}: {
  initialSnapshot: ScanSnapshot;
  canViewDiagnostics?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [overrideState, setOverrideState] = useState<{ base: ScanSnapshot; value: ScanSnapshot } | null>(null);
  const snapshot = overrideState && overrideState.base === initialSnapshot ? overrideState.value : initialSnapshot;
  const setSnapshot = useCallback(
    (next: ScanSnapshot) => {
      setOverrideState({ base: initialSnapshot, value: next });
    },
    [initialSnapshot],
  );
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [resynthesizing, setResynthesizing] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const scrolledDown = window.scrollY > 300;
      const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 220;
      setShowBackToTop(scrolledDown && !nearBottom);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const refreshSnapshot = useCallback(async () => {
    const res = await fetch(`/api/scans/${snapshot.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as ScanSnapshot | null;
    if (data) setSnapshot(data);
    router.refresh();
  }, [router, setSnapshot, snapshot.id]);

  const parsedError = useMemo(
    () => (snapshot.error ? parseScanErrorMessage(snapshot.error.code, snapshot.error.message) : null),
    [snapshot.error],
  );

  const guidebook = snapshot.guidebook;
  const understanding = snapshot.understanding?.siteName ? snapshot.understanding : null;
  const basePath = `/scans/${snapshot.id}`;

  const handleGeneratePdf = async () => {
    setGeneratingPdf(true);
    setToastMessage(null);
    try {
      const response = await fetch(`/api/scans/${snapshot.id}/pdf`, { method: "POST" });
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
      const response = await fetch(`/api/scans/${snapshot.id}/resynthesize`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to regenerate");
      const elapsed = ((performance.now() - startT) / 1000).toFixed(1);
      setToastMessage({ type: "success", text: `Guidebook regenerated in ${elapsed}s from cached evidence.` });
      if (data.snapshot) {
        setSnapshot(data.snapshot);
      }
      router.refresh();
    } catch (err) {
      setToastMessage({ type: "error", text: err instanceof Error ? err.message : "Regeneration failed" });
    } finally {
      setResynthesizing(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  const isTabActive = (segment: string) => pathname === `${basePath}/${segment}`;

  return (
    <ScanReportProvider value={{ snapshot, setSnapshot, refreshSnapshot }}>
      <div className="evidence-dashboard">
        <section className="result-header">
          <div className="result-heading">
            <div className="result-kicker-row">
              <Link href="/guidebooks" className="result-back-link">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12.5 8h-9M7.25 4.25 3.5 8l3.75 3.75" />
                </svg>
                <span>Guidebooks</span>
              </Link>
              <span
                className={`result-state ${snapshot.status === "completed" ? "complete" : "partial"}`}
              >
                {snapshot.status === "completed"
                  ? "Ready for handover"
                  : snapshot.status === "partial"
                    ? "Review required"
                    : snapshot.status.replaceAll("_", " ")}
              </span>
            </div>

            <h1>{guidebook?.title || snapshot.title || "WordPress User Guidebook"}</h1>

            <div className="result-meta-row">
              <a className="result-site" href={snapshot.siteUrl} target="_blank" rel="noreferrer">
                {snapshot.siteUrl}
              </a>
              {guidebook && (
                <>
                  <span className="result-meta-sep" aria-hidden="true">·</span>
                  <span className="result-summary">
                    {guidebook.stepsCount} steps · {guidebook.readTimeMinutes} min read · {snapshot.screens.length} screenshots
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="result-actions">
            {guidebook && (
              <>
                <button
                  type="button"
                  className="result-primary-action"
                  onClick={handleGeneratePdf}
                  disabled={generatingPdf}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>{generatingPdf ? "Generating PDF…" : "Download PDF"}</span>
                </button>
                <button
                  type="button"
                  className="result-secondary-action"
                  onClick={handleResynthesize}
                  disabled={resynthesizing}
                >
                  {resynthesizing ? "Regenerating…" : "Regenerate"}
                </button>
              </>
            )}
            <Link href="/scan" className="result-secondary-action">
              New capture
            </Link>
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
              <Link href={`${basePath}/missing-figures`} className="result-review-btn">
                Review missing figures{parsedError?.items?.length ? ` (${parsedError.items.length + (parsedError.moreCount || 0)})` : ""}
              </Link>
            </div>
            {canViewDiagnostics && (
              <details className="result-review-details">
                <summary>Technical details</summary>
                <div className="error-details-structured">
                  <div className="error-code-row">
                    <span className="error-code-badge">{snapshot.error.code}</span>
                  </div>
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
                          <Link href={`${basePath}/missing-figures`}>
                            Open Missing figures tab to view &amp; recapture all →
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <pre className="error-raw-dump">{snapshot.error.message}</pre>
                  )}
                </div>
              </details>
            )}
          </div>
        )}

        {toastMessage && (
          <div
            className={`sc-team-notice ${toastMessage.type === "error" ? "is-err" : "is-ok"}`}
            role={toastMessage.type === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            <span className="sc-notice-badge" aria-hidden="true">
              {toastMessage.type === "error" ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v4" />
                  <path d="M12 16h.01" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              )}
            </span>
            <div className="sc-notice-body">
              <strong className="sc-notice-title">{toastMessage.text}</strong>
            </div>
            <button
              type="button"
              className="sc-notice-close"
              onClick={() => setToastMessage(null)}
              aria-label="Dismiss notice"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
        )}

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
                {canViewDiagnostics && <span className="error-code-badge">{snapshot.error.code}</span>}
                <strong className="error-banner-title">
                  {canViewDiagnostics
                    ? parsedError?.headline || snapshot.error.code.replace(/_/g, " ")
                    : snapshot.status === "blocked"
                      ? "WordPress capture was blocked by the site or firewall"
                      : "Capture did not complete"}
                </strong>
              </div>
            </div>
            {canViewDiagnostics ? (
              parsedError?.items && parsedError.items.length > 0 ? (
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
              )
            ) : (
              <p className="error-banner-body">
                {snapshot.status === "blocked"
                  ? "Verify your WordPress login details, check the site URL (www vs non-www), or ask your Developer to allowlist the scanner IP if a hosting firewall blocked sign-in."
                  : "Start a fresh capture from Connect WordPress site or contact a Developer if this site fails repeatedly."}
              </p>
            )}
          </div>
        )}

        <nav className="result-tabs" aria-label="Guidebook views">
          <Link href={`${basePath}/guidebook`} className={`result-tab ${isTabActive("guidebook") ? "is-active" : ""}`}>
            Guidebook
          </Link>
          <Link href={`${basePath}/screenshots`} className={`result-tab ${isTabActive("screenshots") ? "is-active" : ""}`}>
            Screenshots <span>{snapshot.screens.length}</span>
          </Link>
          {canViewDiagnostics && snapshot.plan && (
            <Link href={`${basePath}/plan`} className={`result-tab ${isTabActive("plan") ? "is-active" : ""}`}>
              Capture plan
            </Link>
          )}
          {canViewDiagnostics && understanding && (
            <Link href={`${basePath}/understanding`} className={`result-tab ${isTabActive("understanding") ? "is-active" : ""}`}>
              System understanding
            </Link>
          )}
          {canViewDiagnostics && (
            <Link href={`${basePath}/safety-log`} className={`result-tab ${isTabActive("safety-log") ? "is-active" : ""}`}>
              Safety log
            </Link>
          )}
          {snapshot.status === "partial" && (
            <Link href={`${basePath}/missing-figures`} className={`result-tab ${isTabActive("missing-figures") ? "is-active" : ""}`}>
              Missing figures
            </Link>
          )}
        </nav>

        {children}

        <p className="retention-note">
          Evidence is stored for 30 days. Temporary WordPress credentials are wiped immediately after scan completion.
        </p>

        {showBackToTop && (
          <button
            type="button"
            className="back-to-top-btn"
            onClick={scrollToTop}
            aria-label="Back to top"
            title="Scroll back to top"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            <span>Back to top</span>
          </button>
        )}
      </div>
    </ScanReportProvider>
  );
}
