"use client";

import { useCallback, useEffect, useState } from "react";
import Header from "./components/Header";
import LoadingScanner from "./components/LoadingScanner";
import EvidenceDashboard from "./components/EvidenceDashboard";
import type { ScanSnapshot } from "@/lib/scans/types";

interface ScanSession {
  scanId: string;
  accessToken: string;
}

interface UserScanItem {
  id: string;
  siteUrl: string;
  title?: string;
  status: string;
  stage: string;
  createdAt: string;
  completedAt?: string;
  screensCount: number;
}

const TERMINAL_STATUSES = new Set(["completed", "partial", "blocked", "failed", "cancelled"]);

const PRESET_SITES = [
  {
    name: "GX Six",
    description: "WordPress Core & Elementor Pro",
    url: "https://gx.six.my/wp-admin",
    username: "admin@gx",
    password: "5A02LYsF8#xjh",
    prompt: "Generate a comprehensive customer manual for managing GX Six: covering logging in, editing pages with Elementor, media library uploads, and content management.",
    badge: "🌟 Recommended",
  },
  {
    name: "Earthen Chem",
    description: "WordPress Core & Elementor Catalog",
    url: "https://earthenchem.six.my/wp-admin",
    username: "admin@earthenchem",
    password: "Q1YqTkNm$Oyoj",
    prompt: "Generate a comprehensive customer manual for managing Earthen Chem: covering logging in, product catalogs, editing pages with Elementor, and media uploads.",
    badge: "🧪 Production Site",
  },
  {
    name: "PPC Recruitment",
    description: "WordPress & Elementor Recruitment Site",
    url: "https://ppc-recruitment.four.my/wp-admin",
    username: "admin-ppc",
    password: "2Gjm&#5MLd%o5(u7btU&*Qq(",
    prompt: "Generate a comprehensive customer manual for managing PPC Recruitment: covering logging in, editing pages with Elementor, media library uploads, and content management.",
    badge: "🧲 Recruitment Site",
  },
  {
    name: "TMS PLUS",
    description: "WordPress & Elementor Client Site",
    url: "https://tmsplus.six.my/wp-admin",
    username: "admin@tms",
    password: "1owPXu%M#XqPMv9Yb^^bBsgb",
    prompt: "Generate a comprehensive customer manual for managing TMS PLUS: covering logging in, editing pages with Elementor, media library uploads, and content management.",
    badge: "🏢 Client Site",
  },
];

const PROMPT_PRESETS = [
  {
    label: "🏢 GX Six Administrator Manual",
    text: "Generate a comprehensive customer manual for managing GX Six: covering logging in, editing pages with Elementor, media library uploads, and content management.",
  },
  {
    label: "🌿 Earthen Chem Catalog Manual",
    text: "Generate a comprehensive customer manual for managing Earthen Chem: covering logging in, product catalogs, editing pages with Elementor, and media uploads.",
  },
  {
    label: "🛍️ WooCommerce & Variable Products",
    text: "Create a step-by-step guide for creating and managing WooCommerce products, adding size/color attributes, configuring variation pricing, and setting inventory stock.",
  },
  {
    label: "🎨 Elementor Visual Builder & Widgets",
    text: "Create a guide for designing and updating pages using Elementor, adding container layouts, customizing typography and colors, and managing widget settings.",
  },
  {
    label: "📝 Blog & Media Management",
    text: "Create a step-by-step guide for publishing new blog articles, selecting categories, assigning featured images, and uploading optimized media files.",
  },
];

export default function Home() {
  const [siteUrl, setSiteUrl] = useState(PRESET_SITES[0].url);
  const [username, setUsername] = useState(PRESET_SITES[0].username);
  const [password, setPassword] = useState(PRESET_SITES[0].password);
  const [prompt, setPrompt] = useState(PRESET_SITES[0].prompt);
  const [fastTestMode, setFastTestMode] = useState(false);
  const [session, setSession] = useState<ScanSession | null>(null);
  const [snapshot, setSnapshot] = useState<ScanSnapshot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User Auth State
  const [authUser, setAuthUser] = useState<{ id: string; username: string } | null>(null);
  const [authNeedsSetup, setAuthNeedsSetup] = useState(false);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authIsRegister, setAuthIsRegister] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [userScans, setUserScans] = useState<UserScanItem[]>([]);
  const [showScansDrawer, setShowScansDrawer] = useState(false);
  const [workerMsg, setWorkerMsg] = useState<string | null>(null);
  const [workerBusy, setWorkerBusy] = useState(false);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setAuthUser(data.user);
        setAuthNeedsSetup(Boolean(data.needsSetup));
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchUserScans = useCallback(async () => {
    try {
      const res = await fetch("/api/scans", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUserScans(data.scans || []);
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
    void fetchUserScans();
  }, [fetchAuthStatus, fetchUserScans]);

  const loadSnapshot = useCallback(async (activeSession: ScanSession) => {
    const headers: Record<string, string> = {};
    if (activeSession.accessToken) {
      headers["Authorization"] = `Bearer ${activeSession.accessToken}`;
    }
    const response = await fetch(`/api/scans/${activeSession.scanId}`, {
      headers,
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load scan status");
    setSnapshot(data);
    return data as ScanSnapshot;
  }, []);

  useEffect(() => {
    const saved = window.sessionStorage.getItem("guidebook-active-scan");
    if (!saved) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const parsed = JSON.parse(saved) as Partial<ScanSession>;
      if (typeof parsed.scanId === "string") {
        timer = setTimeout(() => setSession({ scanId: parsed.scanId!, accessToken: parsed.accessToken || "" }), 0);
      }
    } catch {
      window.sessionStorage.removeItem("guidebook-active-scan");
    }
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      try {
        const next = await loadSnapshot(session);
        if (!stopped && !TERMINAL_STATUSES.has(next.status)) timer = setTimeout(poll, 2_000);
      } catch (reason) {
        if (!stopped) setError(reason instanceof Error ? reason.message : "Status polling failed");
      }
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadSnapshot, session]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const endpoint = authIsRegister || authNeedsSetup ? "/api/auth/register" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: authUsername, password: authPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");
      setAuthUser(data.user);
      setAuthPassword("");
      void fetchUserScans();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication error");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setAuthUser(null);
      void fetchAuthStatus();
      void fetchUserScans();
    } catch {
      // non-fatal
    }
  };

  const handleWorkerRestart = async (force: boolean) => {
    setWorkerBusy(true);
    setWorkerMsg(null);
    try {
      const res = await fetch("/api/admin/worker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; running?: number };
      if (res.status === 409 && !force) {
        const scans = payload.running || 0;
        if (window.confirm(`Warning: ${scans} scan(s) still running and will be interrupted. Restart the worker anyway?`)) {
          await handleWorkerRestart(true);
          return;
        }
        setWorkerMsg("Restart cancelled — scan still running.");
        return;
      }
      if (!res.ok) {
        setWorkerMsg(payload.error || "Worker restart failed.");
        return;
      }
      setWorkerMsg("Worker restarting — back in about 30 seconds.");
    } catch {
      setWorkerMsg("Worker restart request failed (network).");
    } finally {
      setWorkerBusy(false);
    }
  };

  const applyPreset = (preset: (typeof PRESET_SITES)[0]) => {
    setSiteUrl(preset.url);
    setUsername(preset.username);
    setPassword(preset.password);
    setPrompt(preset.prompt);
  };

  const openPastScan = (scanItem: UserScanItem) => {
    const nextSession = { scanId: scanItem.id, accessToken: "" };
    window.sessionStorage.setItem("guidebook-active-scan", JSON.stringify(nextSession));
    setSession(nextSession);
    setError(null);
    setSnapshot(null);
    setShowScansDrawer(false);
  };

  const startScan = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setSnapshot(null);
    try {
      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteUrl, username, password, prompt, fastTestMode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create scan");
      const nextSession = { scanId: data.scanId, accessToken: data.accessToken };
      window.sessionStorage.setItem("guidebook-active-scan", JSON.stringify(nextSession));
      setSession(nextSession);
      void fetchUserScans();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create scan");
    } finally {
      setSubmitting(false);
    }
  };

  const cancelScan = async () => {
    if (!session || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (session.accessToken) {
        headers["Authorization"] = `Bearer ${session.accessToken}`;
      }
      const res = await fetch(`/api/scans/${session.scanId}`, {
        method: "DELETE",
        headers,
      });
      if (!res.ok) throw new Error("Cancel request was rejected — the scan keeps running.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to cancel scan");
    } finally {
      setCancelling(false);
    }
    await loadSnapshot(session);
  };

  const reset = () => {
    window.sessionStorage.removeItem("guidebook-active-scan");
    setSession(null);
    setSnapshot(null);
    setError(null);
    void fetchUserScans();
  };

  return (
    <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column", position: "relative" }}>
      <Header />
      <div style={{ maxWidth: 1200, width: "100%", margin: "0 auto", padding: "32px 24px 80px" }}>
        {/* Top User Session & Previous Scans Bar */}
        <div
          className="glass-card"
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 20px",
            marginBottom: "28px",
            gap: "12px",
            background: "rgba(15, 23, 42, 0.6)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
          }}
        >
          {authUser ? (
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.92rem", color: "#f8fafc" }}>
                👤 Signed in as <strong>{authUser.username}</strong>
              </span>
              <button
                type="button"
                className="badge badge-indigo"
                onClick={() => setShowScansDrawer(!showScansDrawer)}
                style={{ cursor: "pointer", padding: "6px 12px", fontSize: "0.82rem" }}
              >
                📋 My Previous Scans ({userScans.length})
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", width: "100%" }}>
              <span style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
                {authNeedsSetup ? "👋 Create First Dashboard Account:" : "📱 Sign In to track & resume scans on phone:"}
              </span>
              <form onSubmit={handleAuthSubmit} style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  className="glass-input"
                  placeholder="Username"
                  value={authUsername}
                  onChange={(e) => setAuthUsername(e.target.value)}
                  style={{ padding: "6px 10px", fontSize: "0.85rem", width: "130px" }}
                  required
                />
                <input
                  type="password"
                  className="glass-input"
                  placeholder="Password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  style={{ padding: "6px 10px", fontSize: "0.85rem", width: "130px" }}
                  required
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={authSubmitting}
                  style={{ padding: "6px 14px", fontSize: "0.82rem" }}
                >
                  {authSubmitting ? "..." : authNeedsSetup || authIsRegister ? "Register" : "Sign In"}
                </button>
                {!authNeedsSetup && (
                  <button
                    type="button"
                    onClick={() => setAuthIsRegister(!authIsRegister)}
                    style={{ background: "none", border: "none", color: "#818cf8", fontSize: "0.8rem", cursor: "pointer" }}
                  >
                    {authIsRegister ? "Already have account? Sign In" : "Need account? Register"}
                  </button>
                )}
              </form>
              {authError && <span style={{ color: "#f87171", fontSize: "0.82rem" }}>{authError}</span>}
            </div>
          )}

          {authUser && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => void handleWorkerRestart(false)}
              disabled={workerBusy}
              title="Restart the scan worker (picks up new code). Interrupts running scans only with confirm."
              style={{
                background: "transparent",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "var(--text-muted)",
                padding: "4px 10px",
                borderRadius: "6px",
                fontSize: "0.8rem",
                cursor: workerBusy ? "wait" : "pointer",
              }}
            >
              {workerBusy ? "Restarting…" : "🔄 Restart Worker"}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              style={{
                background: "transparent",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "var(--text-muted)",
                padding: "4px 10px",
                borderRadius: "6px",
                fontSize: "0.8rem",
                cursor: "pointer",
              }}
            >
              Sign Out
            </button>
            {workerMsg && (
              <span style={{ fontSize: "0.8rem", color: "#fbbf24" }}>{workerMsg}</span>
            )}
            </div>
          )}
        </div>

        {/* Previous Scans Drawer / List */}
        {showScansDrawer && (
          <div
            className="glass-card"
            style={{
              padding: "20px",
              marginBottom: "32px",
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(99, 102, 241, 0.3)",
              borderRadius: "12px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ fontSize: "1.1rem", margin: 0, color: "#f8fafc" }}>
                📋 Your Scans History & Active Jobs
              </h3>
              <button
                type="button"
                onClick={() => setShowScansDrawer(false)}
                style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1.2rem" }}
              >
                ✕
              </button>
            </div>
            {userScans.length === 0 ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>No scans found under your account yet.</p>
            ) : (
              <div style={{ display: "grid", gap: "10px", maxHeight: "360px", overflowY: "auto" }}>
                {userScans.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "12px 16px",
                      background: "rgba(30, 41, 59, 0.5)",
                      borderRadius: "8px",
                      border: "1px solid rgba(255, 255, 255, 0.06)",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, color: "#f8fafc", fontSize: "0.92rem" }}>
                        {item.title || item.siteUrl}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "2px" }}>
                        URL: {item.siteUrl} • Created: {new Date(item.createdAt).toLocaleString()} • {item.screensCount} screenshots
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <span
                        className="badge"
                        style={{
                          background: item.status === "completed" ? "rgba(34, 197, 94, 0.2)" : item.status === "failed" || item.status === "blocked" ? "rgba(239, 68, 68, 0.2)" : "rgba(99, 102, 241, 0.2)",
                          color: item.status === "completed" ? "#4ade80" : item.status === "failed" || item.status === "blocked" ? "#f87171" : "#818cf8",
                          fontSize: "0.75rem",
                          padding: "4px 8px",
                        }}
                      >
                        {item.status.toUpperCase()}
                      </span>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => openPastScan(item)}
                        style={{ padding: "6px 14px", fontSize: "0.82rem" }}
                      >
                        {item.status === "completed" ? "View Guidebook" : "Open / Track"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {session && snapshot && !TERMINAL_STATUSES.has(snapshot.status) && (
          <LoadingScanner snapshot={snapshot} onCancel={cancelScan} cancelling={cancelling} />
        )}

        {session && snapshot && TERMINAL_STATUSES.has(snapshot.status) && (
          <EvidenceDashboard snapshot={snapshot} session={session} onReset={reset} onSnapshotUpdate={setSnapshot} />
        )}

        {!session && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 32 }}>
            <div className="badge badge-indigo" style={{ padding: "8px 18px" }}>
              ⚡ AI-First Playwright Guidebook Automation
            </div>
            <div style={{ textAlign: "center", maxWidth: 850 }}>
              <h1 style={{ fontSize: "clamp(2.4rem, 6vw, 3.7rem)", lineHeight: 1.12, marginBottom: 18 }}>
                Instruct AI to generate
                <span className="gradient-text-vibrant"> step-by-step client guidebooks</span>
              </h1>
              <p style={{ color: "var(--text-secondary)", fontSize: "1.08rem", lineHeight: 1.7, maxWidth: 720, margin: "0 auto" }}>
                Tell the AI what manual you need. The AI analyzes your WordPress setup, creates an automation plan, navigates Playwright through the real screens, highlights UI elements in red, and writes a complete customer guidebook.
              </p>
            </div>

            {/* Quick 1-Click Preset Sites Selection */}
            <div style={{ width: "100%", maxWidth: 840 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "10px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                ⚡ Quick Select Target Website & Credentials:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "14px" }}>
                {PRESET_SITES.map((site) => {
                  const isSelected = siteUrl === site.url && username === site.username;
                  return (
                    <button
                      key={site.name}
                      type="button"
                      onClick={() => applyPreset(site)}
                      className="glass-card"
                      style={{
                        padding: "16px 18px",
                        textAlign: "left",
                        cursor: "pointer",
                        border: isSelected ? "2px solid #6366f1" : "1px solid rgba(255, 255, 255, 0.08)",
                        background: isSelected ? "rgba(99, 102, 241, 0.15)" : "rgba(30, 41, 59, 0.4)",
                        transition: "all 0.2s ease",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontWeight: 700, fontSize: "1.05rem", color: "#f8fafc" }}>{site.name}</span>
                        <span className="badge badge-indigo" style={{ fontSize: "0.72rem", padding: "2px 8px" }}>{site.badge}</span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "8px" }}>
                        {site.description}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#94a3b8", fontFamily: "monospace" }}>
                        User: {site.username}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <form className="glass-card scan-form" onSubmit={startScan} style={{ width: "100%", maxWidth: 840, padding: 32 }}>
              <div style={{ display: "grid", gap: 20 }}>
                {/* Prompt Section */}
                <div style={{ display: "grid", gap: 8 }}>
                  <label className="field-label" style={{ fontSize: "1rem", fontWeight: 600, color: "#f8fafc" }}>
                    ✍️ Designer Instructions / Guidebook Prompt
                  </label>
                  <textarea
                    className="glass-input"
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe what guidebook you want (e.g. How to manage products, create variable attributes, edit motorcycle ACF fields...)"
                    required
                    style={{ resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }}
                  />
                  {/* Preset Pills */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "4px" }}>
                    <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", alignSelf: "center" }}>Quick templates:</span>
                    {PROMPT_PRESETS.map((preset) => (
                      <button
                        type="button"
                        key={preset.label}
                        className="badge badge-indigo"
                        onClick={() => setPrompt(preset.text)}
                        style={{ cursor: "pointer", border: "1px solid rgba(99, 102, 241, 0.4)", background: prompt === preset.text ? "rgba(99, 102, 241, 0.3)" : "rgba(30, 41, 59, 0.5)" }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <hr style={{ border: 0, borderTop: "1px solid rgba(255, 255, 255, 0.08)", margin: "4px 0" }} />

                {/* Target Site & Credentials */}
                <label className="field-label">
                  WordPress Site or Admin URL
                  <input
                    className="glass-input"
                    type="url"
                    value={siteUrl}
                    onChange={(event) => setSiteUrl(event.target.value)}
                    placeholder="https://gx.six.my/wp-admin"
                    required
                  />
                </label>
                <div className="credential-grid">
                  <label className="field-label">
                    Temporary WordPress Username
                    <input
                      className="glass-input"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="admin@gx"
                      autoComplete="username"
                      required
                    />
                  </label>
                  <label className="field-label">
                    Password
                    <input
                      className="glass-input"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="5A02LYsF8#xjh"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    padding: "12px 16px",
                    background: fastTestMode ? "rgba(99, 102, 241, 0.18)" : "rgba(30, 41, 59, 0.4)",
                    border: `1px solid ${fastTestMode ? "rgba(99, 102, 241, 0.5)" : "rgba(255, 255, 255, 0.08)"}`,
                    borderRadius: "10px",
                    transition: "all 0.2s ease",
                  }}
                >
                  <input
                    type="checkbox"
                    id="fastTestMode"
                    checked={fastTestMode}
                    onChange={(e) => setFastTestMode(e.target.checked)}
                    style={{ width: 20, height: 20, cursor: "pointer", accentColor: "#6366f1" }}
                  />
                  <label htmlFor="fastTestMode" style={{ cursor: "pointer", fontSize: "0.92rem", color: "#f8fafc" }}>
                    <strong>⚡ Fast Test Mode:</strong> Instant Guidebook Generation (~2s) using cached screenshot evidence
                  </label>
                </div>

                {error && <div className="error-banner">{error}</div>}
                <button className="btn-primary" type="submit" disabled={submitting} style={{ justifyContent: "center", fontSize: "1.05rem", padding: "14px 28px" }}>
                  {submitting ? "Starting AI Pipeline…" : fastTestMode ? "⚡ Generate Instant Guidebook (Fast Mode)" : "🚀 Generate AI Guidebook"}
                </button>
              </div>
            </form>

            <div className="feature-grid">
              {[
                ["01", "AI Action Planning", "Google Gemini & Multimodal AI analyze site structure and plan exact step-by-step browser workflows."],
                ["02", "Automated Visual Highlights", "Playwright navigates each step, highlights buttons and tabs with red callouts, and captures crisp screenshots."],
                ["03", "Client-Ready Export", "Instantly produces a comprehensive Markdown/DOCX user manual with safe working rules and figure references."],
              ].map(([number, title, copy]) => (
                <div className="glass-card feature-card" key={number}>
                  <span className="feature-number">{number}</span>
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {session && !snapshot && !error && (
          <div className="glass-card" style={{ maxWidth: 700, padding: 32, margin: "40px auto", textAlign: "center" }}>
            Connecting to AI worker…
          </div>
        )}
        {session && error && !snapshot && (
          <div className="glass-card" style={{ maxWidth: 700, padding: 32, margin: "40px auto", textAlign: "center" }}>
            <div className="error-banner">{error}</div>
            <button className="btn-secondary" onClick={reset} style={{ marginTop: 20 }}>Start over</button>
          </div>
        )}
      </div>
    </main>
  );
}
