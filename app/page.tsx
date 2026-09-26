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
const TERMINAL_STATUSES = new Set(["completed", "partial", "blocked", "failed", "cancelled"]);

const PROMPT_PRESETS = [
  {
    label: "🏢 TMS Plus Client Manual",
    text: "Generate a comprehensive customer manual for managing TMS Plus: covering logging in, partner directory records, editing pages with Elementor, media uploads, and form inquiries.",
  },
  {
    label: "🏍️ Fast Bikes Manual",
    text: "Generate a comprehensive customer manual for managing Fast Bikes: covering logging in, adding accessories, variable products with colors and pricing, motorcycle ACF specs, and editing pages with Elementor.",
  },
  {
    label: "🛍️ WooCommerce & Variable Products",
    text: "Create a step-by-step guide for creating and managing WooCommerce products, adding size/color attributes, configuring variation pricing, and setting inventory stock.",
  },
  {
    label: "⚙️ Custom Post Types & ACF",
    text: "Create a guide for managing custom post type records and Advanced Custom Fields (ACF), including banner images, specifications, and photo galleries.",
  },
  {
    label: "📝 Blog & Media Management",
    text: "Create a step-by-step guide for publishing new blog articles, selecting categories, assigning featured images, and uploading optimized media files.",
  },
];

const SITE_PRESETS = [
  // Testing-only convenience: live secrets below are visible in source and
  // in the shipped client bundle. Rotate both accounts after testing.
  {
    name: "TMS Plus",
    url: "https://tmsplus.six.my/",
    username: "admin@tms",
    password: "1owPXu%M#XqPMv9Yb^^bBsgb",
    icon: "🏍️",
    prompt:
      "Generate a complete client operations manual for TMS Plus (tmsplus.six.my), a product catalog website on WordPress + Elementor + WooCommerce. Walk through every workflow picture by picture, in click order: (1) log in at wp-admin and tour the dashboard, (2) hover the site name and click Visit Site to reach the live homepage, (3) click Edit with Elementor in the top toolbar and tour the full editor — widget library search, Content/Style/Advanced inspector, Structure navigator, responsive mobile check, and Update publishing, (4) manage Pages via All Pages and page document settings, (5) upload and organize Media with correct dimensions and alt text, (6) manage product catalog records including custom specification fields, featured images, and categories, (7) publish news posts, (8) edit header/footer navigation menus, (9) review MetForm customer inquiries and export CSV, (10) set Yoast SEO focus keyphrase, title and meta description, (11) purge cache and verify changes in an incognito window, (12) recover from common mistakes with revision history and undo. Every step needs its annotated screenshot — no text-only steps.",
  },
  {
    name: "Grease Expert",
    url: "https://gx.six.my/",
    username: "admin@gx",
    password: "5A02LYsF8#xjh",
    icon: "⚙️",
    prompt:
      "Generate a complete client operations manual for Grease Expert (gx.six.my), a services website on WordPress + Elementor + Astra. Walk through every workflow picture by picture, in click order: (1) log in at wp-admin and tour the dashboard, (2) hover the site name and click Visit Site to reach the live homepage, (3) click Edit with Elementor in the top toolbar and tour the full editor — widget library search, Content/Style/Advanced inspector, Structure navigator, responsive mobile check, and Update publishing, (4) manage Pages via All Pages and page document settings, (5) upload and organize Media with correct dimensions and alt text, (6) publish news and announcement posts, (7) edit header/footer navigation menus, (8) review customer form inquiries and export entries, (9) set SEO titles and meta descriptions, (10) purge LiteSpeed cache and verify changes in an incognito window, (11) recover from common mistakes with revision history and undo. Every step needs its annotated screenshot — no text-only steps.",
  },
  {
    name: "Earthen Chem",
    url: "https://earthenchem.six.my/",
    username: "admin@earthenchem",
    password: "Q1YqTkNm$Oyoj",
    icon: "🌿",
    prompt:
      "Generate a complete client operations manual for Earthen Chem (earthenchem.six.my), a product catalog website on WordPress + Elementor. Walk through every workflow picture by picture, in click order: (1) log in at wp-admin and tour the dashboard, (2) hover the site name and click Visit Site to reach the live homepage, (3) click Edit with Elementor in the top toolbar and tour the full editor — widget library search, Content/Style/Advanced inspector, Structure navigator, responsive mobile check, and Update publishing, (4) manage Pages via All Pages and page document settings, (5) upload and organize Media with correct dimensions and alt text, (6) manage product catalog records including specifications, images, and categories, (7) publish news posts, (8) edit header/footer navigation menus, (9) review customer form inquiries and export entries, (10) set SEO titles and meta descriptions, (11) purge cache and verify changes in an incognito window, (12) recover from common mistakes with revision history and undo. Every step needs its annotated screenshot — no text-only steps.",
  },
];

const ACTIVE_SCAN_KEY = "guidebook-active-scan";

/** Shared-tab session storage: localStorage survives new tabs, reloads, and
 *  OS-evicted tabs on the same browser — sessionStorage (per-tab) dropped
 *  users back to a fresh screen and orphaned their running scan. Falls back
 *  to one legacy sessionStorage entry once, then migrates it over. */
function readStoredSession(): ScanSession | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SCAN_KEY) || window.sessionStorage.getItem(ACTIVE_SCAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScanSession>;
    if (typeof parsed.scanId !== "string" || typeof parsed.accessToken !== "string") return null;
    return { scanId: parsed.scanId, accessToken: parsed.accessToken };
  } catch {
    return null;
  }
}

function writeStoredSession(nextSession: ScanSession | null): void {
  try {
    if (nextSession) {
      window.localStorage.setItem(ACTIVE_SCAN_KEY, JSON.stringify(nextSession));
    } else {
      window.localStorage.removeItem(ACTIVE_SCAN_KEY);
    }
    window.sessionStorage.removeItem(ACTIVE_SCAN_KEY);
  } catch {
    // Private-mode storage denial must never break the form.
  }
}

/** Cross-device handoff: the scan handle also lives in the URL so the link
 *  can be copied from laptop to phone (browsers never share storage).
 *  Anyone holding the link can view that scan — fine for staging. */
function readUrlSession(): ScanSession | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const scanId = params.get("scan");
    const accessToken = params.get("token");
    if (scanId && accessToken) return { scanId, accessToken };
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

function writeUrlSession(nextSession: ScanSession | null): void {
  try {
    const url = new URL(window.location.href);
    if (nextSession) {
      url.searchParams.set("scan", nextSession.scanId);
      url.searchParams.set("token", nextSession.accessToken);
    } else {
      url.searchParams.delete("scan");
      url.searchParams.delete("token");
    }
    window.history.replaceState(null, "", url.toString());
  } catch {
    // Ignore history API failures.
  }
}

export default function Home() {
  const [siteUrl, setSiteUrl] = useState(SITE_PRESETS[0].url);  const [username, setUsername] = useState(SITE_PRESETS[0].username);
  const [password, setPassword] = useState(SITE_PRESETS[0].password);
  const [prompt, setPrompt] = useState(SITE_PRESETS[0].prompt);
  const [fastTestMode, setFastTestMode] = useState(false);
  const [session, setSession] = useState<ScanSession | null>(null);
  const [snapshot, setSnapshot] = useState<ScanSnapshot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [recentScans, setRecentScans] = useState<Array<{ id: string; siteUrl: string; title?: string; status: string; createdAt: string }>>([]);

  const refreshAuth = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/status", { cache: "no-store" });
      const data = await response.json();
      if (data.authenticated) {
        setAuthUser(data.username);
        const listResponse = await fetch("/api/scans", { cache: "no-store" });
        if (listResponse.ok) {
          const listData = await listResponse.json();
          setRecentScans(Array.isArray(listData.scans) ? listData.scans : []);
        }
      } else {
        setAuthUser(null);
        setNeedsSetup(Boolean(data.needsSetup));
        setRecentScans([]);
      }
    } catch {
      // Auth panel is best-effort; scanning works anonymously regardless.
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const submitAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const response = await fetch(needsSetup ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: authUsername, password: authPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Authentication failed");
      setAuthPassword("");
      await refreshAuth();
    } catch (reason) {
      setAuthError(reason instanceof Error ? reason.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors on logout.
    }
    setAuthUser(null);
    setRecentScans([]);
  };

  const openRecentScan = (scanId: string) => {
    // Access falls back to session-cookie ownership server-side.
    const nextSession = { scanId, accessToken: "" };
    writeStoredSession(nextSession);
    writeUrlSession(nextSession);
    setSession(nextSession);
  };

  const loadSnapshot = useCallback(async (activeSession: ScanSession) => {
    const response = await fetch(`/api/scans/${activeSession.scanId}`, {
      headers: { Authorization: `Bearer ${activeSession.accessToken}` },
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load scan status");
    setSnapshot(data);
    return data as ScanSnapshot;
  }, []);

  useEffect(() => {
    // URL first (shared link from another device), then this browser's storage.
    const nextSession = readUrlSession() || readStoredSession();
    if (!nextSession) return;
    writeStoredSession(nextSession);
    const timer = setTimeout(() => setSession(nextSession), 0);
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
        const message = reason instanceof Error ? reason.message : "Status polling failed";
        // Dead handle (revoked/expired scan): forget it so a revisit starts fresh.
        if (/unauthorized|scan not found/i.test(message)) {
          writeStoredSession(null);
          writeUrlSession(null);
        }
        if (!stopped) setError(message);
      }
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadSnapshot, session]);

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
      setPassword("");
      const nextSession = { scanId: data.scanId, accessToken: data.accessToken };
      writeStoredSession(nextSession);
      writeUrlSession(nextSession);
      setSession(nextSession);
      void refreshAuth();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create scan");
    } finally {
      setSubmitting(false);
    }
  };

  const cancelScan = async () => {
    if (!session) return;
    await fetch(`/api/scans/${session.scanId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    await loadSnapshot(session);
  };

  const reset = () => {
    writeStoredSession(null);
    writeUrlSession(null);
    setSession(null);
    setSnapshot(null);
    setError(null);
    setPassword("");
  };

  return (
    <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column", position: "relative" }}>
      <Header />
      <div style={{ maxWidth: 1200, width: "100%", margin: "0 auto", padding: "40px 24px 80px" }}>
        {session && snapshot && !TERMINAL_STATUSES.has(snapshot.status) && (
          <LoadingScanner snapshot={snapshot} onCancel={cancelScan} />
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

            <div className="glass-card" style={{ width: "100%", maxWidth: 840, padding: 24 }}>
              {!authUser ? (
                <form onSubmit={submitAuth} style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
                  <div style={{ flex: "1 1 200px" }}>
                    <label className="field-label">
                      {needsSetup ? "Create dashboard username" : "Dashboard username"}
                      <input
                        className="glass-input"
                        value={authUsername}
                        onChange={(e) => setAuthUsername(e.target.value)}
                        autoComplete="username"
                        required
                      />
                    </label>
                  </div>
                  <div style={{ flex: "1 1 200px" }}>
                    <label className="field-label">
                      Dashboard password
                      <input
                        className="glass-input"
                        type="password"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        autoComplete={needsSetup ? "new-password" : "current-password"}
                        required
                      />
                    </label>
                  </div>
                  <button type="submit" className="btn-primary" disabled={authBusy} style={{ padding: "10px 22px" }}>
                    {authBusy ? "…" : needsSetup ? "Create account & sign in" : "Sign in"}
                  </button>
                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", flexBasis: "100%" }}>
                    {needsSetup
                      ? "No account exists yet — this creates the first one. Sign in to sync scans across your laptop and phone."
                      : "Optional — sign in to see your recent scans on any device."}
                  </span>
                  {authError && (
                    <span style={{ fontSize: "0.82rem", color: "#f87171", flexBasis: "100%" }}>{authError}</span>
                  )}
                </form>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                    <span style={{ fontSize: "0.9rem", color: "#f8fafc" }}>
                      👤 Signed in as <strong>{authUser}</strong>
                    </span>
                    <button type="button" className="btn-secondary" onClick={logout} style={{ padding: "6px 14px", fontSize: "0.82rem" }}>
                      Sign out
                    </button>
                  </div>
                  {recentScans.length > 0 && (
                    <div style={{ display: "grid", gap: "8px" }}>
                      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>My recent scans (opens on this device too):</span>
                      {recentScans.map((scan) => (
                        <button
                          key={scan.id}
                          type="button"
                          onClick={() => openRecentScan(scan.id)}
                          className="glass-card"
                          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "10px 14px", cursor: "pointer", textAlign: "left", background: "rgba(30, 41, 59, 0.4)" }}
                        >
                          <span style={{ fontSize: "0.85rem", color: "#f8fafc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {scan.title || new URL(scan.siteUrl).hostname}
                          </span>
                          <span className={`badge ${scan.status === "completed" ? "badge-emerald" : "badge-indigo"}`}>
                            {scan.status}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>🌐 Target site:</span>
                  {SITE_PRESETS.map((preset) => {
                    const selected = siteUrl.replace(/\/+$/, "") === preset.url.replace(/\/+$/, "");
                    return (
                      <button
                        type="button"
                        key={preset.url}
                        className="badge badge-indigo"
                        onClick={() => {
                          setSiteUrl(preset.url);
                          setUsername(preset.username);
                          setPassword(preset.password);
                          setPrompt(preset.prompt);
                        }}
                        style={{ cursor: "pointer", border: "1px solid rgba(99, 102, 241, 0.4)", background: selected ? "rgba(99, 102, 241, 0.3)" : "rgba(30, 41, 59, 0.5)" }}
                      >
                        {preset.icon} {preset.name}
                      </button>
                    );
                  })}
                </div>
                <label className="field-label">
                  WordPress Site Homepage URL
                  <input
                    className="glass-input"
                    type="url"
                    value={siteUrl}
                    onChange={(event) => setSiteUrl(event.target.value)}
                    placeholder="https://tmsplus.six.my/"
                    required
                  />
                  <span className="field-hint">Use the public homepage address — not wp-login.php or wp-admin. Login details go below.</span>
                </label>
                <div className="credential-grid">
                  <label className="field-label">
                    Temporary WordPress Username
                    <input
                      className="glass-input"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="temp-username"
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
                      placeholder="Enter temporary password"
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
