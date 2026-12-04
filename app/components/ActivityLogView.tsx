"use client";

import { useMemo, useState } from "react";
import type { AuditEvent, DashboardRole } from "@/lib/scans/db";

type AuditCategory = "all" | "access" | "auth" | "system";

const PAGE_SIZE = 15;

const ROLE_LABEL: Record<DashboardRole, string> = {
  web_designer: "Web Designer",
  admin: "Administrator",
  developer: "Developer",
};

const ACTION_LABELS: Record<string, string> = {
  "user.created": "Member added",
  "user.role_changed": "Role changed",
  "user.access_updated": "Access updated",
  "user.enabled": "Access restored",
  "user.disabled": "Access disabled",
  "user.deleted": "Member removed",
  "user.recovery_reset": "Recovery key reset",
  "auth.password_changed": "Password changed",
  "auth.password_reset": "Password reset",
  "auth.recovery_rotated": "Recovery key rotated",
  "worker.restarted": "Worker restarted",
  "ai_config.updated": "AI config updated",
};

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function classifyCategory(action: string): Exclude<AuditCategory, "all"> {
  if (action.startsWith("user.")) return "access";
  if (action.startsWith("auth.")) return "auth";
  return "system";
}

function actionTone(action: string): "chip-err" | "chip-warn" | "chip-ok" | "chip-muted" {
  if (action === "user.deleted" || action === "user.disabled") return "chip-err";
  if (action === "user.recovery_reset" || action === "auth.password_reset" || action === "auth.recovery_rotated" || action === "worker.restarted") {
    return "chip-warn";
  }
  if (action === "user.created" || action === "user.enabled") return "chip-ok";
  return "chip-muted";
}

function formatTarget(event: AuditEvent): { primary: string; secondary?: string } {
  const metaUsername = typeof event.metadata?.username === "string" ? event.metadata.username : null;
  if (metaUsername) {
    return {
      primary: formatDisplayName(metaUsername),
      secondary: `@${metaUsername}`,
    };
  }
  const shortId = event.targetId && event.targetId.length > 12 ? `${event.targetId.slice(0, 8)}…` : event.targetId;
  return {
    primary: event.targetType.charAt(0).toUpperCase() + event.targetType.slice(1),
    secondary: shortId,
  };
}

export default function ActivityLogView({ events }: { events: AuditEvent[] }) {
  const [category, setCategory] = useState<AuditCategory>("all");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const counts = useMemo(() => {
    let access = 0;
    let auth = 0;
    let system = 0;
    for (const ev of events) {
      const cat = classifyCategory(ev.action);
      if (cat === "access") access += 1;
      else if (cat === "auth") auth += 1;
      else system += 1;
    }
    return { total: events.length, access, auth, system };
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (category !== "all" && classifyCategory(ev.action) !== category) return false;
      if (!q) return true;
      const metaUser = typeof ev.metadata?.username === "string" ? ev.metadata.username.toLowerCase() : "";
      const label = (ACTION_LABELS[ev.action] || ev.action).toLowerCase();
      return (
        ev.actorUsername.toLowerCase().includes(q) ||
        ev.action.toLowerCase().includes(q) ||
        label.includes(q) ||
        metaUser.includes(q) ||
        ev.targetType.toLowerCase().includes(q)
      );
    });
  }, [category, events, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const showingStart = filtered.length === 0 ? 0 : pageStart + 1;
  const showingEnd = Math.min(filtered.length, pageStart + PAGE_SIZE);

  return (
    <div className="sc-dash-flow">
      {/* ================= BAND 1: CLEAN ACTIVITY RIBBON ================= */}
      <section className="sc-vitals-ribbon" aria-label="Activity summary">
        <div className="sc-context-head">
          <h2 className="sc-context-title">Activity log</h2>
          <p className="sc-context-meta">
            Audited account, authentication, and engine changes across the workspace
          </p>
        </div>

        <div className="sc-vitals-strip cols-3">
          <div className="sc-vital-item">
            <span className="sc-vital-label">Recorded events</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.total}</strong>
            </div>
            <span className="sc-vital-sub">Latest 250 actions</span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Team &amp; access</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.access}</strong>
            </div>
            <span className="sc-vital-sub">Role, status, and removals</span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Auth &amp; engine</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.auth + counts.system}</strong>
            </div>
            <span className="sc-vital-sub">Passwords, keys, and worker</span>
          </div>
        </div>
      </section>

      {/* ================= BAND 2: FILTER PILLS + INLINE SEARCH ================= */}
      <div className="sc-team-toolbar">
        <div className="sc-filter-pills" role="tablist" aria-label="Filter audit events">
          {(
            [
              ["all", "All", counts.total],
              ["access", "Team & access", counts.access],
              ["auth", "Auth", counts.auth],
              ["system", "Engine", counts.system],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={category === key}
              className={`sc-filter-pill ${category === key ? "active" : ""}`}
              onClick={() => {
                setCategory(key);
                setCurrentPage(1);
              }}
            >
              <span>{label}</span>
              <span className="sc-pill-count">{count}</span>
            </button>
          ))}
        </div>

        <div className="sc-inline-filter">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7.5" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Filter by actor or action"
            aria-label="Filter audit events"
          />
        </div>
      </div>

      {/* ================= BAND 3: PORCELAIN ARCHIVAL AUDIT LEDGER ================= */}
      <section className="sc-lib-table-wrap" aria-label="Audit events table">
        <table className="sc-lib-table">
          <thead>
            <tr>
              <th>Actor</th>
              <th>Action</th>
              <th>Target</th>
              <th className="col-right">Date</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((event) => {
              const target = formatTarget(event);
              return (
                <tr key={event.id}>
                  <td>
                    <div className="sc-lib-site">
                      <strong>{formatDisplayName(event.actorUsername)}</strong>
                      <span className="sc-lib-muted">{ROLE_LABEL[event.actorRole]}</span>
                    </div>
                  </td>
                  <td>
                    <span className={`sc-status-chip ${actionTone(event.action)}`}>
                      {ACTION_LABELS[event.action] || event.action.replaceAll(".", " ")}
                    </span>
                  </td>
                  <td>
                    <div className="sc-lib-site">
                      <strong>{target.primary}</strong>
                      {target.secondary && <span className="sc-lib-muted sc-dev-code">{target.secondary}</span>}
                    </div>
                  </td>
                  <td className="col-right sc-lib-muted sc-tabular">
                    {formatDate(event.createdAt)}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="sc-dev-empty-cell">
                  {events.length === 0
                    ? "No audited actions recorded yet"
                    : "No events match your current filter"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {filtered.length > PAGE_SIZE && (
        <div className="sc-lib-pagination">
          <span className="sc-lib-page-info">
            Showing {showingStart}–{showingEnd} of {filtered.length}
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
  );
}
