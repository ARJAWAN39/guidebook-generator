"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import type { DashboardRole, UserScanSummary } from "@/lib/scans/db";

const PAGE_SIZE = 18;

const roleLabel: Record<DashboardRole, string> = {
  web_designer: "Web designer",
  admin: "Administrator",
  developer: "Developer",
};

type StatusFilter = "all" | "completed" | "followup" | "partial" | "issues" | "other";
type ViewMode = "grid" | "list";

function isTerminal(status: string): boolean {
  return ["completed", "partial", "blocked", "failed", "cancelled"].includes(status);
}

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function cleanManualTitle(title: string | null | undefined, host: string): string {
  if (!title) return host;
  const cleaned = title
    .replace(/^Dashboard\s*[‹<—–-]\s*/i, "")
    .replace(/\s*—\s*WordPress$/i, "")
    .trim();
  return cleaned || host;
}

function formatDateCompact(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-MY", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function formatDayShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso.slice(5, 10);
  }
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function getToneForStatus(status: string): "ok" | "warn" | "err" | "live" | "muted" {
  if (status === "completed") return "ok";
  if (!isTerminal(status)) return "live";
  if (status === "partial") return "warn";
  if (status === "blocked" || status === "failed") return "err";
  return "muted";
}

function statusMeta(status: string): { label: string; shortLabel: string; badgeClass: string; summary: string } {
  switch (status) {
    case "completed":
      return {
        label: "Ready for handover",
        shortLabel: "Ready",
        badgeClass: "ops-lib-badge badge-completed",
        summary: "All planned figures verified for A4 PDF handover",
      };
    case "partial":
      return {
        label: "Needs review",
        shortLabel: "Needs review",
        badgeClass: "ops-lib-badge badge-partial",
        summary: "Some figures need recapture before final handover",
      };
    case "blocked":
      return {
        label: "Action needed",
        shortLabel: "Action needed",
        badgeClass: "ops-lib-badge badge-blocked",
        summary: "Login or firewall blocked capture — inspect and retry",
      };
    case "failed":
      return {
        label: "Action needed",
        shortLabel: "Action needed",
        badgeClass: "ops-lib-badge badge-failed",
        summary: "Capture did not finish cleanly — start a fresh run",
      };
    case "cancelled":
      return {
        label: "Stopped",
        shortLabel: "Stopped",
        badgeClass: "ops-lib-badge badge-cancelled",
        summary: "Capture stopped manually before completion",
      };
    default:
      return {
        label: "In progress",
        shortLabel: "Running",
        badgeClass: "ops-lib-badge badge-active",
        summary: "Capture running in background",
      };
  }
}

function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8h9M8.5 4l4 4-4 4" />
    </svg>
  );
}

interface GuidebooksLibraryProps {
  scans: UserScanSummary[];
  initialQuery?: string;
  opsMode?: boolean;
  isDeveloper?: boolean;
}

export default function GuidebooksLibrary({
  scans,
  initialQuery = "",
  opsMode = false,
  isDeveloper = false,
}: GuidebooksLibraryProps) {
  const [localQuery, setLocalQuery] = useState(initialQuery);
  const [inlineFilter, setInlineFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [currentPage, setCurrentPage] = useState(1);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const filterInitRef = useRef(true);

  const activeQuery = opsMode ? (inlineFilter.trim() || initialQuery) : localQuery;

  // Smooth fade-glide when switching status tabs, view mode, or page
  useEffect(() => {
    if (filterInitRef.current) {
      filterInitRef.current = false;
      return;
    }
    const surface = surfaceRef.current;
    if (!surface || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const items = surface.querySelectorAll<HTMLElement>(".sc-folio-card, .sc-lib-row, .sc-lib-empty-card");
    if (items.length === 0) return;
    gsap.fromTo(
      items,
      { y: 10, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.36,
        stagger: 0.024,
        ease: "power3.out",
        overwrite: "auto",
        clearProps: "transform,opacity",
      },
    );
  }, [statusFilter, currentPage, activeQuery, viewMode]);

  const statusCounts = useMemo(() => {
    let completed = 0;
    let partial = 0;
    let issues = 0;
    let other = 0;
    let followup = 0;
    for (const s of scans) {
      if (s.status === "completed") completed += 1;
      else if (s.status === "partial") {
        partial += 1;
        followup += 1;
      } else if (s.status === "blocked" || s.status === "failed") {
        issues += 1;
        followup += 1;
      } else {
        other += 1;
        if (!isTerminal(s.status)) followup += 1;
      }
    }
    return { all: scans.length, completed, followup, partial, issues, other };
  }, [scans]);

  const filteredScans = useMemo(() => {
    const q = activeQuery.trim().toLowerCase();
    return scans.filter((scan) => {
      if (statusFilter === "completed" && scan.status !== "completed") return false;
      if (
        statusFilter === "followup" &&
        !(
          !isTerminal(scan.status) ||
          scan.status === "partial" ||
          scan.status === "blocked" ||
          scan.status === "failed"
        )
      ) {
        return false;
      }
      if (statusFilter === "partial" && scan.status !== "partial") return false;
      if (statusFilter === "issues" && scan.status !== "blocked" && scan.status !== "failed") return false;
      if (
        statusFilter === "other" &&
        (scan.status === "completed" || scan.status === "partial" || scan.status === "blocked" || scan.status === "failed")
      ) {
        return false;
      }

      if (!q) return true;
      return (
        scan.siteUrl.toLowerCase().includes(q) ||
        (scan.title && scan.title.toLowerCase().includes(q)) ||
        (scan.owner?.username && scan.owner.username.toLowerCase().includes(q)) ||
        (isDeveloper && scan.errorCode && scan.errorCode.toLowerCase().includes(q))
      );
    });
  }, [activeQuery, isDeveloper, scans, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredScans.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRows = filteredScans.slice(pageStart, pageStart + PAGE_SIZE);

  const selectFilter = (next: StatusFilter) => {
    setStatusFilter(next);
    setCurrentPage(1);
  };

  if (opsMode) {
    const showingStart = filteredScans.length === 0 ? 0 : pageStart + 1;
    const showingEnd = Math.min(filteredScans.length, pageStart + PAGE_SIZE);

    return (
      <div className="sc-dash-flow">
        {/* ================= BAND 1: ARCHITECTURAL HEADER + PURE NUMERIC VITALS ================= */}
        <section className="sc-vitals-ribbon" aria-label="Guidebooks summary">
          <div className="sc-context-head">
            <h2 className="sc-context-title">
              {isDeveloper ? "Documentation archive" : "Client guidebooks"}
            </h2>
            <p className="sc-context-meta">
              {initialQuery.trim() ? (
                <>
                  Search results for “{initialQuery.trim()}” · {filteredScans.length} found ·{" "}
                  <Link href="/guidebooks" className="sc-inline-reset">
                    Clear search
                  </Link>
                </>
              ) : scans.length === 0 ? (
                "Client WordPress manuals ready to review and export"
              ) : (
                `Showing ${showingStart}–${showingEnd} of ${filteredScans.length} manual${filteredScans.length === 1 ? "" : "s"}`
              )}
            </p>
          </div>

          <div className="sc-vitals-strip cols-3">
            <div className="sc-vital-item">
              <span className="sc-vital-label">Total manuals</span>
              <div className="sc-vital-val-row">
                <strong className="sc-vital-num">{statusCounts.all}</strong>
              </div>
              <span className="sc-vital-sub">
                {statusCounts.all > 0 ? "In workspace archive" : "No manuals yet"}
              </span>
            </div>

            <div className="sc-vital-item">
              <span className="sc-vital-label">Ready PDF</span>
              <div className="sc-vital-val-row">
                <strong className="sc-vital-num">{statusCounts.completed}</strong>
              </div>
              <span className="sc-vital-sub">
                {statusCounts.completed > 0 ? "Verified for client handover" : "Waiting for first site"}
              </span>
            </div>

            <div className="sc-vital-item">
              <span className="sc-vital-label">Needs follow-up</span>
              <div className="sc-vital-val-row">
                <strong className="sc-vital-num">{statusCounts.followup}</strong>
              </div>
              <span className="sc-vital-sub">
                {statusCounts.followup > 0 ? "Review or recapture figures" : "All clear"}
              </span>
            </div>
          </div>
        </section>

        {/* ================= BAND 2: STUDIO FILTER PILLS + VIEW SWITCHER ================= */}
        {scans.length > 0 && (
          <div className="sc-lib-toolbar">
            <div className="sc-filter-pills" role="tablist" aria-label="Filter guidebooks by status">
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === "all"}
                className={`sc-filter-pill ${statusFilter === "all" ? "active" : ""}`}
                onClick={() => selectFilter("all")}
              >
                <span>All</span>
                <span className="sc-pill-count">{statusCounts.all}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === "completed"}
                className={`sc-filter-pill ${statusFilter === "completed" ? "active" : ""}`}
                onClick={() => selectFilter("completed")}
              >
                <span>Ready</span>
                <span className="sc-pill-count">{statusCounts.completed}</span>
              </button>
              {isDeveloper ? (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === "partial"}
                    className={`sc-filter-pill ${statusFilter === "partial" ? "active" : ""}`}
                    onClick={() => selectFilter("partial")}
                  >
                    <span>Needs review</span>
                    <span className="sc-pill-count">{statusCounts.partial}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === "issues"}
                    className={`sc-filter-pill ${statusFilter === "issues" ? "active" : ""}`}
                    onClick={() => selectFilter("issues")}
                  >
                    <span>Blocked / failed</span>
                    <span className="sc-pill-count">{statusCounts.issues}</span>
                  </button>
                  {statusCounts.other > 0 && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={statusFilter === "other"}
                      className={`sc-filter-pill ${statusFilter === "other" ? "active" : ""}`}
                      onClick={() => selectFilter("other")}
                    >
                      <span>Other</span>
                      <span className="sc-pill-count">{statusCounts.other}</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === "followup"}
                  className={`sc-filter-pill ${statusFilter === "followup" ? "active" : ""}`}
                  onClick={() => selectFilter("followup")}
                >
                  <span>Needs follow-up</span>
                  <span className="sc-pill-count">{statusCounts.followup}</span>
                </button>
              )}
            </div>

            <div className="sc-lib-tools-right">
              <div className="sc-inline-filter">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
                <input
                  type="text"
                  value={inlineFilter}
                  onChange={(e) => {
                    setInlineFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Filter client or domain"
                  aria-label="Filter guidebooks by client or domain"
                />
                {inlineFilter && (
                  <button
                    type="button"
                    className="sc-inline-clear"
                    onClick={() => setInlineFilter("")}
                    aria-label="Clear filter"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="sc-view-toggle" role="group" aria-label="Archive layout">
                <button
                  type="button"
                  className={`sc-view-btn ${viewMode === "grid" ? "active" : ""}`}
                  onClick={() => setViewMode("grid")}
                  aria-label="Folio grid view"
                  aria-pressed={viewMode === "grid"}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={`sc-view-btn ${viewMode === "list" ? "active" : ""}`}
                  onClick={() => setViewMode("list")}
                  aria-label="List table view"
                  aria-pressed={viewMode === "list"}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================= BAND 3: SCULPTURAL PORCELAIN ARCHIVE SURFACE ================= */}
        <div ref={surfaceRef} className="sc-lib-stage">
          {scans.length === 0 ? (
            <section className="sc-lib-empty-card" aria-label="Empty guidebook archive">
              <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
                <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
              </svg>

              <div className="sc-lib-empty-inner">
                <div className="sc-lib-empty-mark" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22V5.5Z" />
                    <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
                  </svg>
                </div>

                <h3 className="sc-lib-empty-title">Your guidebook archive is empty</h3>
                <p className="sc-lib-empty-desc">
                  Connect a live WordPress website to capture screens and build your first print-ready A4 client handover manual.
                </p>

                <div className="sc-lib-empty-actions">
                  <Link href="/scan" className="sc-bezel-cta">
                    <span>Connect WordPress site</span>
                    <ArrowRightIcon />
                  </Link>
                  <Link href="/dashboard" className="sc-pill-btn">
                    Back to overview
                  </Link>
                </div>
              </div>
            </section>
          ) : pageRows.length === 0 ? (
            <section className="sc-lib-empty-card is-compact" aria-label="No matching guidebooks">
              <div className="sc-lib-empty-inner">
                <h3 className="sc-lib-empty-title">No matching guidebooks</h3>
                <p className="sc-lib-empty-desc">
                  Try clearing your search or switching back to all statuses.
                </p>
                <div className="sc-lib-empty-actions">
                  {statusFilter !== "all" && (
                    <button type="button" className="sc-pill-btn" onClick={() => selectFilter("all")}>
                      Show all manuals
                    </button>
                  )}
                  {inlineFilter && (
                    <button type="button" className="sc-pill-btn" onClick={() => setInlineFilter("")}>
                      Clear filter
                    </button>
                  )}
                  {initialQuery.trim() && (
                    <Link href="/guidebooks" className="sc-pill-btn">
                      Clear search
                    </Link>
                  )}
                </div>
              </div>
            </section>
          ) : viewMode === "grid" ? (
            <div className="sc-lib-folio-grid">
              {pageRows.map((scan) => {
                const host = extractHostname(scan.siteUrl);
                const displayTitle = cleanManualTitle(scan.title, host);
                const titleMatchesHost = displayTitle.toLowerCase() === host.toLowerCase();
                const monogram = displayTitle.charAt(0).toUpperCase() || "W";
                const tone = getToneForStatus(scan.status);
                const meta = statusMeta(scan.status);
                const terminal = isTerminal(scan.status);

                const primaryHref = !terminal
                  ? `/scans/${scan.id}/monitor`
                  : scan.status === "partial"
                    ? `/scans/${scan.id}/missing-figures`
                    : `/scans/${scan.id}/guidebook`;

                const primaryLabel = !terminal
                  ? "Monitor"
                  : scan.status === "completed"
                    ? "Open"
                    : scan.status === "partial"
                      ? "Repair"
                      : "Inspect";

                return (
                  <Link key={scan.id} href={primaryHref} className="sc-folio-card">
                    <span className="sc-folio-ear">
                      <span>{meta.shortLabel}</span>
                      <svg className="sc-folio-ear-curve" viewBox="0 0 22 26" fill="none" preserveAspectRatio="none" aria-hidden="true">
                        <path d="M0 0 C8 0 12 26 22 26 L0 26 Z" fill="var(--sc-surface)" />
                        <path d="M0 0.5 C8 0.5 12 25.5 22 25.5" stroke="var(--sc-hairline)" strokeWidth="1" fill="none" />
                      </svg>
                    </span>

                    <div className="sc-folio-sheet">
                      <div className="sc-folio-content">
                        <div className="sc-folio-header">
                          <span className="sc-folio-emblem" aria-hidden="true">{monogram}</span>
                          <div className="sc-folio-ident">
                            <strong className="sc-folio-title" title={displayTitle}>
                              {displayTitle}
                            </strong>
                            <span className="sc-folio-host" title={scan.siteUrl}>
                              {titleMatchesHost ? "WordPress manual" : host}
                            </span>
                          </div>
                        </div>

                        <p className="sc-folio-note">{meta.summary}</p>

                        <div className="sc-folio-foot">
                          <span className="sc-folio-date">
                            {formatDayShort(scan.createdAt)}
                            {scan.owner ? ` · ${formatDisplayName(scan.owner.username)}` : ""}
                            {isDeveloper ? ` · ${scan.screensCount} fig` : ""}
                          </span>
                          <span className="sc-folio-pill">
                            {primaryLabel} <ArrowRightIcon />
                          </span>
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <section className="sc-lib-table-card" aria-label="Guidebooks list">
              <div className="sc-lib-table-wrap">
                <table className="sc-lib-table">
                  <thead>
                    <tr>
                      <th>Client website</th>
                      {isDeveloper && <th>Evidence</th>}
                      <th>Status</th>
                      <th>Created</th>
                      <th className="is-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((scan) => {
                      const host = extractHostname(scan.siteUrl);
                      const displayTitle = cleanManualTitle(scan.title, host);
                      const titleMatchesHost = displayTitle.toLowerCase() === host.toLowerCase();
                      const terminal = isTerminal(scan.status);
                      const tone = getToneForStatus(scan.status);
                      const meta = statusMeta(scan.status);

                      const primaryHref = !terminal
                        ? `/scans/${scan.id}/monitor`
                        : scan.status === "partial"
                          ? `/scans/${scan.id}/missing-figures`
                          : `/scans/${scan.id}/guidebook`;

                      const primaryLabel = !terminal
                        ? "Live monitor"
                        : scan.status === "completed"
                          ? "Open manual"
                          : scan.status === "partial"
                            ? "Repair figures"
                            : "Inspect";

                      return (
                        <tr key={scan.id} className="sc-lib-row">
                          <td>
                            <div className="sc-lib-site">
                              <span className="sc-folio-emblem" aria-hidden="true">
                                {displayTitle.charAt(0).toUpperCase() || "W"}
                              </span>
                              <div className="sc-lib-site-text">
                                <strong title={displayTitle}>{displayTitle}</strong>
                                <span>
                                  {titleMatchesHost ? "WordPress manual" : host}
                                  {scan.owner ? ` · ${formatDisplayName(scan.owner.username)}` : ""}
                                  {isDeveloper && scan.owner ? ` (${roleLabel[scan.owner.role]})` : ""}
                                </span>
                              </div>
                            </div>
                          </td>

                          {isDeveloper && (
                            <td className="sc-lib-muted">
                              {scan.screensCount} screen{scan.screensCount === 1 ? "" : "s"}
                            </td>
                          )}

                          <td>
                            <span className={`sc-status-chip chip-${tone}`}>
                              {meta.shortLabel}
                            </span>
                          </td>

                          <td className="sc-lib-muted">
                            <time dateTime={scan.createdAt}>{formatDateCompact(scan.createdAt)}</time>
                          </td>

                          <td className="is-right">
                            <div className="sc-lib-row-actions">
                              {isDeveloper && terminal && scan.screensCount > 0 && (
                                <Link href={`/scans/${scan.id}/screenshots`} className="sc-pill-btn">
                                  Screenshots
                                </Link>
                              )}
                              <Link
                                href={primaryHref}
                                className={`sc-pill-btn ${scan.status === "completed" ? "is-primary-soft" : ""}`}
                              >
                                <span>{primaryLabel}</span>
                                <ArrowRightIcon />
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {filteredScans.length > PAGE_SIZE && (
            <div className="sc-lib-pagination">
              <span className="sc-lib-page-info">
                Showing {showingStart}–{showingEnd} of {filteredScans.length}
              </span>
              <div className="sc-lib-page-controls">
                <button
                  type="button"
                  className="sc-pill-btn"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span className="sc-lib-page-num">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  className="sc-pill-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="history-panel" aria-labelledby="history-title">
      <div className="panel-heading">
        <div>
          <h2 id="history-title">Recent guidebooks</h2>
          <p>
            {scans.length === 0
              ? "Completed and active guidebooks will appear here."
              : `${scans.length} guidebook${scans.length === 1 ? "" : "s"} in your workspace.`}
          </p>
        </div>
        <div className="ops-webdesigner-tools">
          <input
            type="search"
            className="ops-inline-search"
            placeholder="Search guidebooks…"
            value={localQuery}
            onChange={(e) => {
              setLocalQuery(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Search guidebooks"
          />
          <Link href="/scan" className="ops-lib-btn-pri is-brand">
            + New guidebook
          </Link>
        </div>
      </div>

      {filteredScans.length === 0 ? (
        <p className="empty-copy">
          {scans.length === 0
            ? "No guidebooks yet. Start a capture to create the first one."
            : "No guidebooks match your search."}
        </p>
      ) : (
        <div className="history-list">
          {filteredScans.map((item) => {
            const terminal = isTerminal(item.status);
            const meta = statusMeta(item.status);
            const host = extractHostname(item.siteUrl);
            const displayTitle = cleanManualTitle(item.title, host);
            return (
              <article className="history-item" key={item.id}>
                <div className="history-copy">
                  <h3>{displayTitle}</h3>
                  <p>
                    <span>{host}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={item.createdAt}>
                      {formatDateCompact(item.createdAt)}
                    </time>
                  </p>
                </div>
                <div className="history-actions">
                  <span className={meta.badgeClass}>
                    {meta.label}
                  </span>
                  <Link
                    href={terminal ? `/scans/${item.id}/guidebook` : `/scans/${item.id}/monitor`}
                    className="ops-lib-btn-pri"
                  >
                    <span>{terminal ? "Open guidebook" : "View progress"}</span>
                    <ArrowRightIcon />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
