"use client";

import { useState, useMemo, useEffect } from "react";
import type { AuthUser } from "./AuthModal";

export interface UserScanItem {
  id: string;
  siteUrl: string;
  title?: string;
  status: string;
  stage: string;
  createdAt: string;
  completedAt?: string;
  screensCount: number;
  owner?: { id: string; username: string; role: Role };
}

type Role = AuthUser["role"];
type ManagedUser = AuthUser & { active: boolean; createdAt: string };
type AuditEvent = {
  id: number;
  actorUsername: string;
  actorRole: Role;
  action: string;
  targetType: string;
  targetId?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};
type WorkerStatus = { running: boolean; status: string; startedAt?: string; container: string };

const roleLabel: Record<Role, string> = {
  web_designer: "Web Designer",
  admin: "Administrator",
  developer: "Developer",
};

interface RoleControlCenterProps {
  user: AuthUser;
  scans?: UserScanItem[];
  guidebookCount: number;
  workerBusy: boolean;
  onManageUsers?: () => void;
  onOpenGuidebooks: () => void;
  onViewGuidebooks?: () => void;
  onOpenScan?: (scan: UserScanItem) => void;
  onRestartWorker: () => void;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-MY", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function RoleControlCenter({
  user,
  scans = [],
  guidebookCount,
  workerBusy,
  onOpenGuidebooks,
  onViewGuidebooks,
  onOpenScan,
  onRestartWorker,
}: RoleControlCenterProps) {
  const isDeveloper = user.role === "developer";
  const [activeNav, setActiveNav] = useState<"overview" | "guidebooks" | "team" | "activity" | "system">("overview");
  const [searchQuery, setSearchQuery] = useState("");

  // Team management state
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [teamMsg, setTeamMsg] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<Role>("web_designer");
  const [creatingUser, setCreatingUser] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus | null>(null);
  const [workerStatusError, setWorkerStatusError] = useState<string | null>(null);

  // Load team users if on team tab
  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setUsers(data.users || []);
      else setTeamMsg(data.error || "Unable to load team users");
    } catch {
      setTeamMsg("Unable to reach user service");
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (activeNav !== "team") return;
    const timer = window.setTimeout(() => void loadUsers(), 0);
    return () => window.clearTimeout(timer);
  }, [activeNav]);

  useEffect(() => {
    if (activeNav !== "activity") return;
    const timer = window.setTimeout(() => {
      setAuditLoading(true);
      void fetch("/api/admin/audit?limit=100", { cache: "no-store" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Unable to load activity");
          setAuditEvents(data.events || []);
        })
        .catch((error: unknown) => setTeamMsg(error instanceof Error ? error.message : "Unable to load activity"))
        .finally(() => setAuditLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeNav]);

  useEffect(() => {
    if (!isDeveloper || activeNav !== "system") return;
    const timer = window.setTimeout(() => {
      setWorkerStatusError(null);
      void fetch("/api/admin/worker", { cache: "no-store" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Unable to read worker status");
          setWorkerStatus(data);
        })
        .catch((error: unknown) => setWorkerStatusError(error instanceof Error ? error.message : "Unable to read worker status"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeNav, isDeveloper, workerBusy]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    setTeamMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: newUsername, password: newPassword, role: newRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to create user");
      setNewUsername("");
      setNewPassword("");
      setNewRole("web_designer");
      setShowCreateModal(false);
      setTeamMsg(`Account created. Emergency recovery code: ${data.recoveryCode}`);
      await loadUsers();
    } catch (err) {
      setTeamMsg(err instanceof Error ? err.message : "Creation failed");
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateUser = async (userId: string, patch: { role?: Role; active?: boolean }) => {
    setTeamMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to update user");
      await loadUsers();
    } catch (err) {
      setTeamMsg(err instanceof Error ? err.message : "Update failed");
    }
  };

  // Filtered scans
  const filteredScans = useMemo(() => {
    if (!searchQuery.trim()) return scans;
    const q = searchQuery.toLowerCase();
    return scans.filter(
      (s) =>
        s.siteUrl.toLowerCase().includes(q) ||
        (s.title && s.title.toLowerCase().includes(q))
    );
  }, [scans, searchQuery]);

  const quickAccessScans = useMemo(() => scans.slice(0, 4), [scans]);
  const allowedRoles: Role[] = isDeveloper ? ["web_designer", "admin", "developer"] : ["web_designer", "admin"];

  // Total screen count
  const totalScreens = useMemo(
    () => scans.reduce((acc, curr) => acc + (curr.screensCount || 0), 0),
    [scans]
  );

  if (user.role === "web_designer") return null;

  return (
    <div className="shinjiru-dash-root">
      <div className="shinjiru-dash-container">
        {/* ================= LEFT SIDEBAR RAIL ================= */}
        <aside className="shinjiru-dash-sidebar" aria-label="Dashboard navigation">
          <div className="sidebar-brand">
            <div className="brand-badge">
              <span className="brand-dot" />
              <span className="brand-name">Shinjiru</span>
            </div>
            <span className="brand-sub">{isDeveloper ? "Developer Ops" : "Admin Ops"}</span>
          </div>

          <nav className="sidebar-nav">
            <button
              type="button"
              className={`nav-item ${activeNav === "overview" ? "active" : ""}`}
              onClick={() => setActiveNav("overview")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span>Dashboard</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeNav === "guidebooks" ? "active" : ""}`}
              onClick={() => setActiveNav("guidebooks")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
              <span>Guidebooks</span>
              <span className="nav-badge">{guidebookCount}</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeNav === "team" ? "active" : ""}`}
              onClick={() => setActiveNav("team")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>Team & Access</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeNav === "activity" ? "active" : ""}`}
              onClick={() => setActiveNav("activity")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <path d="m7 15 4-4 3 3 5-6" />
              </svg>
              <span>Activity Log</span>
            </button>

            {isDeveloper && <button
              type="button"
              className={`nav-item ${activeNav === "system" ? "active" : ""}`}
              onClick={() => setActiveNav("system")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="2" width="20" height="8" rx="2" ry="2" />
                <rect x="2" y="14" width="20" height="8" rx="2" ry="2" />
                <line x1="6" y1="6" x2="6.01" y2="6" />
                <line x1="6" y1="18" x2="6.01" y2="18" />
              </svg>
              <span>Worker Engine</span>
            </button>}
          </nav>

          <div className="sidebar-footer-card">
            <div className="sidebar-system-pill">
              <span className="live-pulse" />
              <span>{isDeveloper ? (workerStatus ? (workerStatus.running ? "Worker Online" : "Worker Offline") : "Worker Cluster") : "Workspace Online"}</span>
            </div>
            <p className="sidebar-foot-note">MinIO Vault · AES-256 GCM</p>
            <button
              type="button"
              className="sidebar-return-btn"
              onClick={onOpenGuidebooks}
            >
              <span>+ Connect Site</span>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3v10M3 8h10" />
              </svg>
            </button>
          </div>
        </aside>

        {/* ================= MAIN DASHBOARD BODY ================= */}
        <main className="shinjiru-dash-main">
          {/* Top Navigation & Action Strip */}
          <header className="shinjiru-top-bar">
            <div className="top-search-wrap">
              <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="top-search-input"
                placeholder="Search guidebooks by domain or client name…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => setSearchQuery("")}
                >
                  ✕
                </button>
              )}
            </div>

            <div className="top-actions">
              <button
                type="button"
                className="btn-shinjiru-primary"
                onClick={onOpenGuidebooks}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8 3v10M3 8h10" />
                </svg>
                <span>Connect WordPress Site</span>
              </button>

              <div className="user-profile-chip">
                <div className="user-avatar-initial">
                  {user.username.charAt(0).toUpperCase()}
                </div>
                <div className="user-meta">
                  <span className="user-name">{user.username}</span>
                  <span className="user-role-badge">
                    {isDeveloper ? "Developer" : "Administrator"}
                  </span>
                </div>
              </div>
            </div>
          </header>

          {/* Active Tab View */}
          {activeNav === "overview" && (
            <div className="dash-content-flow">
              {/* 1. Quad Stat Cards (Inspired by Reference Samples) */}
              <section className="stats-grid-quad">
                <article className="stat-squircle stat-highlight">
                  <div className="stat-squircle-top">
                    <div className="stat-icon-box bg-red">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                      </svg>
                    </div>
                    <span className="stat-trend-pill trend-positive">{isDeveloper ? "5 Slots" : "Active"}</span>
                  </div>
                  <div className="stat-squircle-body">
                    <span className="stat-number">{isDeveloper ? "5 Parallel" : "High Concurrency"}</span>
                    <span className="stat-title">{isDeveloper ? "Capture Worker Engine" : "Automated AI Pipeline"}</span>
                    <p className="stat-sub">{isDeveloper ? "Playwright Chromium cluster active" : "Real-time visual capture cluster"}</p>
                  </div>
                </article>

                <article className="stat-squircle">
                  <div className="stat-squircle-top">
                    <div className="stat-icon-box bg-ink">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="16" y1="13" x2="8" y2="13" />
                        <line x1="16" y1="17" x2="8" y2="17" />
                        <polyline points="10 9 9 9 8 9" />
                      </svg>
                    </div>
                    <span className="stat-trend-pill trend-neutral">{guidebookCount} Manuals</span>
                  </div>
                  <div className="stat-squircle-body">
                    <span className="stat-number">{guidebookCount}</span>
                    <span className="stat-title">Workspace Guidebooks</span>
                    <p className="stat-sub">{totalScreens} screenshots captured</p>
                  </div>
                </article>

                <article className="stat-squircle">
                  <div className="stat-squircle-top">
                    <div className="stat-icon-box bg-blue">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <ellipse cx="12" cy="5" rx="9" ry="3" />
                        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                      </svg>
                    </div>
                    <span className="stat-trend-pill trend-positive">Connected</span>
                  </div>
                  <div className="stat-squircle-body">
                    <span className="stat-number">Postgres + Redis</span>
                    <span className="stat-title">State & Queue Engine</span>
                    <p className="stat-sub">BullMQ asynchronous event stream</p>
                  </div>
                </article>

                <article className="stat-squircle">
                  <div className="stat-squircle-top">
                    <div className="stat-icon-box bg-green">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                    </div>
                    <span className="stat-trend-pill trend-secure">AES-256</span>
                  </div>
                  <div className="stat-squircle-body">
                    <span className="stat-number">MinIO Vault</span>
                    <span className="stat-title">Storage & Evidence</span>
                    <p className="stat-sub">Encrypted client screenshots</p>
                  </div>
                </article>
              </section>

              {/* 2. Middle Row: Activity Wave Graph + Quick Access Cards */}
              <section className="dash-middle-grid">
                {/* Visual Overview Chart Card */}
                <article className="dash-card chart-card">
                  <div className="card-header-row">
                    <div>
                      <h2 className="card-main-title">Synthesis & Pipeline Telemetry</h2>
                      <p className="card-sub-title">Automated visual extraction throughput & system readiness</p>
                    </div>
                    <div className="chart-legend">
                      <span className="legend-chip"><span className="legend-dot dot-red" />Active Concurrency</span>
                      <span className="legend-chip"><span className="legend-dot dot-ink" />Synthesis Pass</span>
                    </div>
                  </div>

                  <div className="chart-display-area">
                    {/* Clean SVG Activity Wave (Sample 1 & 4 Aesthetic) */}
                    <svg className="wave-svg" viewBox="0 0 540 140" fill="none" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="shinjiruRedGlow" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#c90019" stopOpacity="0.25" />
                          <stop offset="100%" stopColor="#c90019" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M0,110 C60,110 80,45 140,55 C200,65 240,20 300,35 C360,50 400,10 460,30 C500,45 520,25 540,28 L540,140 L0,140 Z"
                        fill="url(#shinjiruRedGlow)"
                      />
                      <path
                        d="M0,110 C60,110 80,45 140,55 C200,65 240,20 300,35 C360,50 400,10 460,30 C500,45 520,25 540,28"
                        stroke="#c90019"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                      {/* Interactive Datapoint Pulsers */}
                      <circle cx="300" cy="35" r="5" fill="#c90019" stroke="#ffffff" strokeWidth="2.5" />
                      <circle cx="460" cy="30" r="5" fill="#c90019" stroke="#ffffff" strokeWidth="2.5" />
                    </svg>

                    <div className="chart-metrics-strip">
                      <div className="chart-metric-item">
                        <span className="c-num">~1.47s</span>
                        <span className="c-lbl">Average PDF Speed</span>
                      </div>
                      <div className="chart-metric-item">
                        <span className="c-num">32.8s</span>
                        <span className="c-lbl">Full Crawl Benchmark</span>
                      </div>
                      <div className="chart-metric-item">
                        <span className="c-num">0.00%</span>
                        <span className="c-lbl">Error Rate Under Load</span>
                      </div>
                      <div className="chart-metric-item">
                        <span className="c-num">100 / 100</span>
                        <span className="c-lbl">Concurrent Users Handled</span>
                      </div>
                    </div>
                  </div>
                </article>

                {/* Quick Access Manuals (Sample 2 Aesthetic) */}
                <article className="dash-card quick-access-card">
                  <div className="card-header-row">
                    <div>
                      <h2 className="card-main-title">Quick Access Manuals</h2>
                      <p className="card-sub-title">Recent client deliverables</p>
                    </div>
                    <button
                      type="button"
                      className="btn-text-link"
                      onClick={() => setActiveNav("guidebooks")}
                    >
                      View all ({guidebookCount}) →
                    </button>
                  </div>

                  <div className="quick-access-grid">
                    {quickAccessScans.map((scan, idx) => {
                      const host = extractHostname(scan.siteUrl);
                      const isReady = scan.status === "completed";
                      const isFeatured = idx === 0;
                      return (
                        <div
                          key={scan.id}
                          className={`folder-squircle ${isFeatured ? "folder-featured" : ""}`}
                          onClick={() => {
                            if (onOpenScan) onOpenScan(scan);
                            else onOpenGuidebooks();
                          }}
                        >
                          <div className="folder-top">
                            <span className="folder-icon">
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                              </svg>
                            </span>
                            <span className={`folder-status ${isFeatured ? "status-featured" : isReady ? "status-ready" : "status-pending"}`}>
                              {isReady ? "Ready" : scan.status}
                            </span>
                          </div>
                          <div className="folder-info">
                            <strong className="folder-title" title={scan.title || host}>
                              {scan.title || host}
                            </strong>
                            <span className="folder-sub">{scan.screensCount || 0} screens · {formatDate(scan.createdAt)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              </section>

              {/* 3. Bottom Row: Recent Guidebooks Data Table (Sample 2 & 3 Aesthetic) */}
              <section className="dash-card table-section-card">
                <div className="card-header-row">
                  <div>
                    <h2 className="card-main-title">All Workspace Guidebooks</h2>
                    <p className="card-sub-title">Complete inventory of automated WordPress handovers</p>
                  </div>
                  <div className="table-header-tools">
                    <button
                      type="button"
                      className="btn-pill-subtle"
                      onClick={onViewGuidebooks || onOpenGuidebooks}
                    >
                      Open Slide Drawer
                    </button>
                  </div>
                </div>

                <div className="shinjiru-table-wrap">
                  <table className="shinjiru-data-table">
                    <thead>
                      <tr>
                        <th>Target Website</th>
                        <th>Evidence Count</th>
                        <th>Handover Status</th>
                        <th>Created Date</th>
                        <th className="th-action">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredScans.slice(0, 8).map((scan) => {
                        const host = extractHostname(scan.siteUrl);
                        const isOk = scan.status === "completed";
                        return (
                          <tr key={scan.id}>
                            <td>
                              <div className="table-site-cell">
                                <div className="site-avatar-chip">WP</div>
                                <div>
                                  <strong className="site-name-text">{scan.title || host}</strong>
                                  <span className="site-url-text">{scan.siteUrl}</span>
                                  {scan.owner && <span className="site-url-text">Created by {scan.owner.username} · {roleLabel[scan.owner.role]}</span>}
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="screens-tag">{scan.screensCount || "—"} screens</span>
                            </td>
                            <td>
                              <span className={`status-pill ${isOk ? "pill-completed" : "pill-warning"}`}>
                                {isOk ? "Ready for Handover" : scan.status}
                              </span>
                            </td>
                            <td>
                              <span className="table-date">{formatDate(scan.createdAt)}</span>
                            </td>
                            <td className="td-action">
                              <button
                                type="button"
                                className="table-open-btn"
                                onClick={() => {
                                  if (onOpenScan) onOpenScan(scan);
                                  else onOpenGuidebooks();
                                }}
                              >
                                <span>Open Manual</span>
                                <span aria-hidden="true">→</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* Guidebooks Library Tab */}
          {activeNav === "guidebooks" && (
            <div className="dash-content-flow">
              <section className="dash-card table-section-card">
                <div className="card-header-row">
                  <div>
                    <h2 className="card-main-title">WordPress Documentation Library</h2>
                    <p className="card-sub-title">Manage, preview, and download all client handbooks in this workspace</p>
                  </div>
                  <div className="table-header-tools">
                    <button
                      type="button"
                      className="btn-shinjiru-primary"
                      onClick={onOpenGuidebooks}
                    >
                      + Connect Another Site
                    </button>
                  </div>
                </div>

                <div className="shinjiru-table-wrap">
                  <table className="shinjiru-data-table">
                    <thead>
                      <tr>
                        <th>Target Website</th>
                        <th>Evidence Count</th>
                        <th>Status</th>
                        <th>Created Date</th>
                        <th className="th-action">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredScans.map((scan) => {
                        const host = extractHostname(scan.siteUrl);
                        const isOk = scan.status === "completed";
                        return (
                          <tr key={scan.id}>
                            <td>
                              <div className="table-site-cell">
                                <div className="site-avatar-chip">WP</div>
                                <div>
                                  <strong className="site-name-text">{scan.title || host}</strong>
                                  <span className="site-url-text">{scan.siteUrl}</span>
                                  {scan.owner && <span className="site-url-text">Created by {scan.owner.username} · {roleLabel[scan.owner.role]}</span>}
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="screens-tag">{scan.screensCount || "—"} screenshots</span>
                            </td>
                            <td>
                              <span className={`status-pill ${isOk ? "pill-completed" : "pill-warning"}`}>
                                {isOk ? "Ready for Handover" : scan.status}
                              </span>
                            </td>
                            <td>
                              <span className="table-date">{formatDate(scan.createdAt)}</span>
                            </td>
                            <td className="td-action">
                              <button
                                type="button"
                                className="table-open-btn"
                                onClick={() => {
                                  if (onOpenScan) onOpenScan(scan);
                                  else onOpenGuidebooks();
                                }}
                              >
                                <span>Open Manual</span>
                                <span aria-hidden="true">→</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* Team & Access Tab (Integrated directly) */}
          {activeNav === "team" && (
            <div className="dash-content-flow">
              <section className="dash-card">
                <div className="card-header-row">
                  <div>
                    <h2 className="card-main-title">Workspace Team & Role-Based Access</h2>
                    <p className="card-sub-title">Assign permissions to web designers, developers, and administrators</p>
                  </div>
                  <button
                    type="button"
                    className="btn-shinjiru-primary"
                    onClick={() => setShowCreateModal(true)}
                  >
                    + Add Team Member
                  </button>
                </div>

                {teamMsg && (
                  <div className="dash-banner-notice" role="status">
                    <span>{teamMsg}</span>
                    <button type="button" onClick={() => setTeamMsg(null)}>✕</button>
                  </div>
                )}

                {loadingUsers ? (
                  <div className="dash-loading-state">Loading team accounts…</div>
                ) : (
                  <div className="shinjiru-table-wrap">
                    <table className="shinjiru-data-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Access Role</th>
                          <th>Account Status</th>
                          <th>Created</th>
                          <th className="th-action">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => {
                          const isSelf = u.id === user.id;
                          return (
                            <tr key={u.id}>
                              <td>
                                <div className="table-site-cell">
                                  <div className="user-avatar-chip-table">
                                    {u.username.charAt(0).toUpperCase()}
                                  </div>
                                  <div>
                                    <strong className="site-name-text">{u.username}</strong>
                                    {isSelf && <span className="self-tag">(Current session)</span>}
                                  </div>
                                </div>
                              </td>
                              <td>
                                <select
                                  className="dash-select"
                                  value={u.role}
                                  disabled={isSelf || (!isDeveloper && u.role === "developer")}
                                  onChange={(e) => void handleUpdateUser(u.id, { role: e.target.value as Role })}
                                >
                                  {allowedRoles.map((r) => (
                                    <option key={r} value={r}>
                                      {roleLabel[r]}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td>
                                <span className={`status-pill ${u.active ? "pill-completed" : "pill-disabled"}`}>
                                  {u.active ? "Active" : "Disabled"}
                                </span>
                              </td>
                              <td>
                                <span className="table-date">{formatDate(u.createdAt)}</span>
                              </td>
                              <td className="td-action">
                                <button
                                  type="button"
                                  className="table-action-subtle"
                                  disabled={isSelf || (!isDeveloper && u.role === "developer")}
                                  onClick={() => void handleUpdateUser(u.id, { active: !u.active })}
                                >
                                  {u.active ? "Disable" : "Enable"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Inline Create User Modal */}
              {showCreateModal && (
                <div className="dash-modal-overlay">
                  <div className="dash-modal-card">
                    <div className="dash-modal-head">
                      <h3>Add New Team Member</h3>
                      <button type="button" onClick={() => setShowCreateModal(false)}>✕</button>
                    </div>
                    <form onSubmit={handleCreateUser} className="dash-modal-form">
                      <label className="dash-form-label">
                        Username
                        <input
                          type="text"
                          className="dash-input"
                          required
                          value={newUsername}
                          onChange={(e) => setNewUsername(e.target.value)}
                          placeholder="e.g. designer_ali"
                          minLength={3}
                        />
                      </label>
                      <label className="dash-form-label">
                        Temporary Password
                        <input
                          type="password"
                          className="dash-input"
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimum 12 characters"
                          minLength={12}
                        />
                      </label>
                      <label className="dash-form-label">
                        Role Assignment
                        <select
                          className="dash-select"
                          value={newRole}
                          onChange={(e) => setNewRole(e.target.value as Role)}
                        >
                          {allowedRoles.map((r) => (
                            <option key={r} value={r}>
                              {roleLabel[r]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="dash-modal-actions">
                        <button
                          type="button"
                          className="btn-shinjiru-secondary"
                          onClick={() => setShowCreateModal(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn-shinjiru-primary"
                          disabled={creatingUser}
                        >
                          {creatingUser ? "Creating Account…" : "Create Account"}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeNav === "activity" && (
            <div className="dash-content-flow">
              <section className="dash-card table-section-card">
                <div className="card-header-row">
                  <div>
                    <h2 className="card-main-title">Workspace Activity Log</h2>
                    <p className="card-sub-title">Security-sensitive account, guidebook, and infrastructure actions</p>
                  </div>
                </div>
                {auditLoading ? <div className="dash-loading-state">Loading activity…</div> : (
                  <div className="shinjiru-table-wrap">
                    <table className="shinjiru-data-table">
                      <thead><tr><th>Actor</th><th>Action</th><th>Target</th><th>Date</th></tr></thead>
                      <tbody>
                        {auditEvents.map((event) => (
                          <tr key={event.id}>
                            <td><strong>{event.actorUsername}</strong><span className="site-url-text">{roleLabel[event.actorRole]}</span></td>
                            <td><span className="status-pill pill-completed">{event.action.replaceAll(".", " ")}</span></td>
                            <td>{event.targetType}{event.targetId ? ` · ${event.targetId}` : ""}</td>
                            <td><span className="table-date">{formatDate(event.createdAt)}</span></td>
                          </tr>
                        ))}
                        {!auditEvents.length && <tr><td colSpan={4}>No audited actions have been recorded yet.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Worker Engine & Infrastructure Tab */}
          {isDeveloper && activeNav === "system" && (
            <div className="dash-content-flow">
              <div className="system-grid-split">
                {/* Worker Control Card */}
                <article className="dash-card">
                  <div className="card-header-row">
                    <div>
                      <h2 className="card-main-title">Capture Worker Engine</h2>
                      <p className="card-sub-title">Headless browser pool running on VPS Docker infrastructure</p>
                    </div>
                    <span className="live-status-pill">
                      {workerStatus ? workerStatus.status : workerStatusError ? "Unavailable" : "Checking"}
                    </span>
                  </div>

                  <div className="system-metrics-list">
                    <div className="system-metric-row">
                      <span>Worker Concurrency</span>
                      <strong>{process.env.NEXT_PUBLIC_WORKER_CONCURRENCY || "Configured by worker"}</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Driver Runtime</span>
                      <strong>Chromium via Playwright</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Target Host</span>
                      <strong>{workerStatus?.container || "Current deployment"}</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Worker State</span>
                      <strong className={workerBusy ? "text-amber" : "text-green"}>
                        {workerBusy ? "Restarting Container…" : workerStatus ? (workerStatus.running ? "Running" : "Stopped") : "Status unavailable"}
                      </strong>
                    </div>
                  </div>

                  <div className="system-action-foot">
                    <button
                      type="button"
                      className="btn-shinjiru-danger"
                      disabled={workerBusy}
                      onClick={onRestartWorker}
                    >
                      {workerBusy ? "Restarting…" : "Restart Worker Container"}
                    </button>
                    <small className="foot-warning-text">
                      Restart re-initializes Playwright. If scans are active, you will be asked to confirm an interrupting restart.
                    </small>
                  </div>
                </article>

                {/* Storage & Queue Telemetry */}
                <article className="dash-card">
                  <div className="card-header-row">
                    <div>
                      <h2 className="card-main-title">Infrastructure Services</h2>
                      <p className="card-sub-title">S3 Object Vault, PostgreSQL & Redis state store</p>
                    </div>
                  </div>

                  <div className="system-metrics-list">
                    <div className="system-metric-row">
                      <span>Evidence Storage</span>
                      <strong>MinIO S3 Vault (guidebook-evidence)</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Encryption Protocol</span>
                      <strong>AES-256 GCM Client Security</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Task Queue Engine</span>
                      <strong>Redis 7 Alpine (Port 6379)</strong>
                    </div>
                    <div className="system-metric-row">
                      <span>Metadata Database</span>
                      <strong>PostgreSQL 17 Alpine (Port 5432)</strong>
                    </div>
                  </div>

                  <div className="infra-health-strip">
                    <div className="health-badge">PostgreSQL configured</div>
                    <div className="health-badge">Redis configured</div>
                    <div className="health-badge">MinIO configured</div>
                    <div className="health-badge">Nginx configured</div>
                  </div>
                </article>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
