"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import "./workspace.css";
import guideOutputCapture from "../Figure41-FIXED.png";
import editorStructureCapture from "../Figure52-FIXED.png";
import workflowCapture from "../Figure32-LIVE3.png";
import Header from "./components/Header";
import LoadingScanner from "./components/LoadingScanner";
import EvidenceDashboard from "./components/EvidenceDashboard";
import AuthModal, { type AuthMode, type AuthResult, type AuthUser } from "./components/AuthModal";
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

interface PublicPreset {
  id: string;
  name: string;
  description: string;
  siteUrl: string;
  prompt: string;
  badge: string;
  available: boolean;
}

const PROMPT_PRESETS = [
  {
    label: "GX Six admin",
    text: "Generate a comprehensive customer manual for managing GX Six: covering logging in, editing pages with Elementor, media library uploads, and content management.",
  },
  {
    label: "Catalog management",
    text: "Generate a comprehensive customer manual for managing Earthen Chem: covering logging in, product catalogs, editing pages with Elementor, and media uploads.",
  },
  {
    label: "WooCommerce products",
    text: "Create a step-by-step guide for creating and managing WooCommerce products, adding size/color attributes, configuring variation pricing, and setting inventory stock.",
  },
  {
    label: "Elementor editing",
    text: "Create a guide for designing and updating pages using Elementor, adding container layouts, customizing typography and colors, and managing widget settings.",
  },
  {
    label: "Blog and media",
    text: "Create a step-by-step guide for publishing new blog articles, selecting categories, assigning featured images, and uploading optimized media files.",
  },
];

export default function Home() {
  const [presets, setPresets] = useState<PublicPreset[]>([]);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [siteUrl, setSiteUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [prompt, setPrompt] = useState("");
  const [fastTestMode, setFastTestMode] = useState(false);
  const [session, setSession] = useState<ScanSession | null>(null);
  const [snapshot, setSnapshot] = useState<ScanSnapshot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User Auth State
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authNeedsSetup, setAuthNeedsSetup] = useState(false);
  const [authModal, setAuthModal] = useState<AuthMode | null>(null);
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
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
        if (data.needsSetup && !data.user) setAuthModal("setup");
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchUserScans = useCallback(async () => {
    try {
      const res = await fetch("/api/scans", { cache: "no-store" });
      if (res.status === 401) {
        setUserScans([]);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setUserScans(data.scans || []);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchPresets = useCallback(async () => {
    try {
      const response = await fetch("/api/presets", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { presets?: PublicPreset[] };
      const available = (data.presets || []).filter((preset) => preset.available);
      setPresets(available);
      if (available[0]) {
        setPresetId(available[0].id);
        setSiteUrl(available[0].siteUrl);
        setPrompt(available[0].prompt);
      }
    } catch {
      // Presets are optional; manual entry remains available.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchAuthStatus();
      void fetchUserScans();
      void fetchPresets();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchAuthStatus, fetchUserScans, fetchPresets]);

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

  const handleAuthSuccess = useCallback(
    (result: AuthResult) => {
      if (result.user) {
        setAuthUser(result.user);
        // A successful login or bootstrap means an account exists.
        setAuthNeedsSetup(false);
        void fetchUserScans();
      }
      setAuthNotice(result.message);
    },
    [fetchUserScans],
  );

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setAuthUser(null);
      setUserScans([]);
      setShowScansDrawer(false);
      setAuthNotice("Signed out.");
      void fetchAuthStatus();
    } catch {
      // non-fatal
    }
  };

  const handleRegenerateRecovery = async () => {
    setWorkerMsg(null);
    try {
      const res = await fetch("/api/auth/recovery", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; recoveryCode?: string };
      if (res.status === 401) {
        setAuthUser(null);
        setAuthModal("signin");
        return;
      }
      if (!res.ok || !data.recoveryCode) throw new Error(data.error || "Could not generate a recovery code");
      setPendingRecoveryCode(data.recoveryCode);
      setAuthModal("signin");
    } catch (reason) {
      setWorkerMsg(reason instanceof Error ? reason.message : "Could not generate a recovery code");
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

  const applyPreset = (preset: PublicPreset) => {
    setPresetId(preset.id);
    setSiteUrl(preset.siteUrl);
    setUsername("");
    setPassword("");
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
        body: JSON.stringify({ presetId: presetId || undefined, siteUrl: presetId ? undefined : siteUrl, username: presetId ? undefined : username, password: presetId ? undefined : password, prompt, fastTestMode }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; scanId?: string; accessToken?: string };
      if (response.status === 401) {
        setAuthUser(null);
        setAuthModal("signin");
        throw new Error("Your session expired. Sign in again to generate a guidebook.");
      }
      if (!response.ok) throw new Error(data.error || "Unable to create scan");
      if (!data.scanId) throw new Error("Unable to create scan");
      const nextSession = { scanId: data.scanId, accessToken: data.accessToken || "" };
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

  if (!session && !authUser) {
    return (
      <main className="marketing-shell" id="main">
        <Header
          user={null}
          scanCount={0}
          workerBusy={workerBusy}
          onSignIn={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}
          onSignOut={() => void handleLogout()}
          onOpenScans={() => setShowScansDrawer(false)}
          onChangePassword={() => setAuthModal("change")}
          onRegenerateRecovery={() => void handleRegenerateRecovery()}
          onRestartWorker={() => void handleWorkerRestart(false)}
        />

        <section className="marketing-hero">
          <div className="marketing-container hero-grid">
            <div className="hero-copy">
              <h1>The website is live.<br />Finish the handover.</h1>
              <p>Guidebook captures real WordPress workflows and turns them into client-ready instructions.</p>
              <div className="hero-actions">
                <button type="button" className="paper-button paper-button-ink" onClick={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}>Create a guidebook</button>
                <a href="#how-it-works" className="text-link">See how it works</a>
              </div>
            </div>

            <figure className="living-manual" aria-labelledby="living-manual-caption">
              <div className="capture-sheet">
                <div className="capture-image-wrap">
                  <Image src={workflowCapture} alt="Live WordPress page with Edit with Elementor highlighted" sizes="(max-width: 900px) 82vw, 42vw" preload />
                </div>
                <p className="capture-caption">Live workflow capture</p>
              </div>
              <div className="evidence-spine" aria-hidden="true"><span>1</span><i /><span>2</span><i /><span>3</span></div>
              <article className="guide-sheet">
                <div className="guide-folio"><span>Guidebook</span><span>Page four</span></div>
                <div className="guide-rule" />
                <p className="guide-section-name">Editing the homepage</p>
                <h2>Open the Structure panel</h2>
                <p>Choose <strong>Structure</strong> in the top bar to see the page hierarchy and select the section you want to edit.</p>
                <div className="guide-figure">
                  <Image src={editorStructureCapture} alt="" sizes="(max-width: 900px) 70vw, 28vw" />
                </div>
                <p className="guide-caption">Figure four. The Structure panel in Elementor.</p>
              </article>
              <figcaption id="living-manual-caption" className="stage-caption">From real screen to usable instruction.</figcaption>
            </figure>
          </div>
          <div className="marketing-container hero-footer-line"><span>Built for agencies, designers and web teams</span><span>Client handovers, documented properly</span></div>
        </section>

        <section className="process-section" id="how-it-works">
          <div className="marketing-container">
            <div className="process-heading"><h2>Your client sees the steps.<br />Not the struggle.</h2><p>The workflow stays grounded in the website you actually built.</p></div>
            <ol className="process-flow">
              <li><span>Choose the task</span><p>Describe what your client needs to manage.</p></li>
              <li><span>Capture the workflow</span><p>Guidebook follows the real interface and records each step.</p></li>
              <li><span>Deliver the guide</span><p>Review the instructions, correct figures and share the result.</p></li>
            </ol>
          </div>
        </section>

        <section className="output-section" id="output">
          <div className="marketing-container output-grid">
            <div className="output-copy"><h2>A finished website deserves a finished handover.</h2><p>Every instruction pairs plain language with evidence from the client’s own WordPress workspace.</p></div>
            <div className="output-spread" aria-label="Example guidebook spread">
              <div className="output-page output-page-left"><span>Website handbook</span><strong>Content<br />management</strong><small>Prepared for the site owner</small></div>
              <div className="output-page output-page-right"><span>Editing pages</span><h3>Add a new page element</h3><Image src={guideOutputCapture} alt="Elementor Add Element control shown as guidebook evidence" sizes="(max-width: 900px) 70vw, 32vw" /><p>Choose Add Element, find the right widget and place it in the page structure.</p></div>
            </div>
          </div>
        </section>

        <section className="security-section" id="security">
          <div className="marketing-container security-grid">
            <h2>Read-only by design.</h2>
            <div><p>Temporary access stays inside your private workspace. The capture engine is built to document workflows without changing the client website.</p><button type="button" className="paper-button paper-button-light" onClick={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}>Create a guidebook</button></div>
          </div>
        </section>

        <footer className="marketing-footer"><div className="marketing-container"><strong>Guidebook</strong><p>The final step of a professional website project.</p><button type="button" className="text-link" onClick={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}>Sign in</button></div></footer>

        <AuthModal open={authModal !== null} mode={authModal ?? "signin"} recoveryCode={pendingRecoveryCode} accountUsername={undefined} onClose={() => { setAuthModal(null); setPendingRecoveryCode(null); }} onModeChange={setAuthModal} onSuccess={handleAuthSuccess} />
      </main>
    );
  }

  if (!session) {
    return (
      <main className="workspace-shell">
        <Header
          user={authUser}
          scanCount={userScans.length}
          workerBusy={workerBusy}
          onSignIn={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}
          onSignOut={() => void handleLogout()}
          onOpenScans={() => setShowScansDrawer((open) => !open)}
          onChangePassword={() => setAuthModal("change")}
          onRegenerateRecovery={() => void handleRegenerateRecovery()}
          onRestartWorker={() => void handleWorkerRestart(false)}
        />
        <div className="workspace-frame">
          {(authNotice || workerMsg) && (
            <div className="app-notice" role="status">
              <span>{authNotice || workerMsg}</span>
              <button type="button" aria-label="Dismiss notification" onClick={() => { setAuthNotice(null); setWorkerMsg(null); }}>
                <span aria-hidden="true">×</span>
              </button>
            </div>
          )}

          {showScansDrawer && (
            <section className="history-panel" aria-labelledby="history-title">
              <div className="panel-heading">
                <div><h2 id="history-title">Recent guidebooks</h2><p>Open an existing run or follow one in progress.</p></div>
                <button type="button" className="icon-button" aria-label="Close recent guidebooks" onClick={() => setShowScansDrawer(false)}><span aria-hidden="true">×</span></button>
              </div>
              {userScans.length === 0 ? <p className="empty-copy">No guidebooks yet. Your first run will appear here.</p> : (
                <div className="history-list">
                  {userScans.map((item) => (
                    <article className="history-item" key={item.id}>
                      <div className="history-copy"><h3>{item.title || item.siteUrl}</h3><p>{new Date(item.createdAt).toLocaleDateString()} · {item.screensCount} screenshots</p></div>
                      <div className="history-actions">
                        <span className={`status-chip status-${item.status}`}>{item.status.replace("_", " ")}</span>
                        <button type="button" className="text-button" onClick={() => openPastScan(item)}>{item.status === "completed" ? "View" : "Track"}</button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="workspace-grid">
            <aside className="workspace-context">
              <div className="context-intro">
                <h1>Turn a live workflow into a clear guidebook.</h1>
                <p>Choose a WordPress site, describe the task, and capture each verified step.</p>
              </div>
              {authUser && (
                <>
                  <div className="target-picker">
                    <div className="section-heading"><h2>Saved sites</h2><span>{presets.length}</span></div>
                    <div className="target-list">
                      {presets.map((site) => {
                        const isSelected = presetId === site.id;
                        return (
                          <button key={site.id} type="button" onClick={() => applyPreset(site)} className={`target-option ${isSelected ? "selected" : ""}`} aria-pressed={isSelected}>
                            <span className="target-monogram" aria-hidden="true">{site.name.charAt(0)}</span>
                            <span className="target-copy"><strong>{site.name}</strong><small>{site.description}</small></span>
                            <span className="selection-mark" aria-hidden="true">{isSelected ? "✓" : ""}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="context-note">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.75 4.5 7v5.25c0 4.14 3.2 7.75 7.5 9 4.3-1.25 7.5-4.86 7.5-9V7L12 3.75Z"/><path d="m9.5 12 1.7 1.7 3.5-3.7"/></svg>
                    <p>Credentials are encrypted for the run and never printed in the guidebook.</p>
                  </div>
                </>
              )}
            </aside>

            <section className="workspace-canvas">
              {authUser ? (
                <form className="scan-form workbench-form" onSubmit={startScan}>
                  <div className="form-heading"><div><h2>Create a guidebook</h2><p>Describe the outcome. We’ll map and capture the workflow.</p></div><span className="step-indicator">New run</span></div>
                  <div className="form-body">
                    <div className="prompt-field">
                      <label className="field-label" htmlFor="guidebook-prompt">What should the guide explain?</label>
                      <textarea id="guidebook-prompt" className="glass-input" rows={6} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="For example: Explain how editors create a product, add variations, update stock, and publish safely." required />
                      <div className="template-list" aria-label="Prompt templates">
                        {PROMPT_PRESETS.map((preset) => <button type="button" key={preset.label} className={prompt === preset.text ? "template-chip selected" : "template-chip"} onClick={() => setPrompt(preset.text)}>{preset.label}</button>)}
                      </div>
                    </div>
                    <div className="form-divider" />
                    <label className="field-label" htmlFor="site-url">WordPress site
                      <input id="site-url" className="glass-input" type="url" value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} onFocus={() => setPresetId(null)} placeholder="https://guidebook.six.my/wp-admin" required />
                    </label>
                    <div className="credential-grid">
                      <label className="field-label" htmlFor="wp-username">Username
                        <input id="wp-username" className="glass-input" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="WordPress username" autoComplete="username" data-1p-ignore="true" data-lpignore="true" required={!presetId} />
                      </label>
                      <label className="field-label" htmlFor="wp-password">Password
                        <input id="wp-password" className="glass-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={presetId ? "Stored securely on the server" : "Temporary WordPress password"} autoComplete="current-password" data-1p-ignore="true" data-lpignore="true" required={!presetId} />
                      </label>
                    </div>
                    <label className={`mode-toggle ${fastTestMode ? "selected" : ""}`} htmlFor="fastTestMode">
                      <input type="checkbox" id="fastTestMode" checked={fastTestMode} onChange={(event) => setFastTestMode(event.target.checked)} />
                      <span className="toggle-control" aria-hidden="true"><span /></span>
                      <span><strong>Use cached evidence</strong><small>Generate a quick preview without recapturing the site.</small></span>
                    </label>
                    {error && <div className="error-banner">{error}</div>}
                    <div className="form-actions">
                      <p>{presetId ? "Saved access will be used for this site." : "Use a temporary account with only the permissions required."}</p>
                      <button className="btn-primary primary-action" type="submit" disabled={submitting}>{submitting ? "Starting…" : fastTestMode ? "Generate preview" : "Start capture"}</button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="signin-gate workbench-signin">
                  <div className="signin-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>
                  <h2>Sign in to begin</h2>
                  <p>Your guidebooks, screenshots, and running jobs stay linked to your private workspace.</p>
                  <div className="signin-actions"><button type="button" className="btn-primary" onClick={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}>{authNeedsSetup ? "Create owner account" : "Sign in"}</button>{authNeedsSetup && <button type="button" className="btn-secondary" onClick={() => setAuthModal("signin")}>Sign in instead</button>}</div>
                </div>
              )}
            </section>
          </div>
          <AuthModal open={authModal !== null} mode={authModal ?? "signin"} recoveryCode={pendingRecoveryCode} accountUsername={authUser?.username} onClose={() => { setAuthModal(null); setPendingRecoveryCode(null); }} onModeChange={setAuthModal} onSuccess={handleAuthSuccess} />
        </div>
      </main>
    );
  }

  return (
    <main className="workspace-shell" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", position: "relative" }}>
      <Header
        user={authUser}
        scanCount={userScans.length}
        workerBusy={workerBusy}
        onSignIn={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}
        onSignOut={() => void handleLogout()}
        onOpenScans={() => setShowScansDrawer((open) => !open)}
        onChangePassword={() => setAuthModal("change")}
        onRegenerateRecovery={() => void handleRegenerateRecovery()}
        onRestartWorker={() => void handleWorkerRestart(false)}
      />
      <div className="workspace-frame session-workspace">
        {(authNotice || workerMsg) && (
          <div className="app-notice" role="status">
            <span>{authNotice || workerMsg}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => {
                setAuthNotice(null);
                setWorkerMsg(null);
              }}
            >
              ✕
            </button>
          </div>
        )}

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

            {authUser ? (
              <>
            {/* Quick 1-Click Preset Sites Selection */}
            <div style={{ width: "100%", maxWidth: 840 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "10px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                ⚡ Quick Select Target Website & Credentials:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "14px" }}>
                {presets.map((site) => {
                  const isSelected = presetId === site.id;
                  return (
                    <button
                      key={site.id}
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
                        {isSelected ? "Using stored server credentials" : "Server-side credential vault"}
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
                    onFocus={() => setPresetId(null)}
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
                      data-1p-ignore="true"
                      data-lpignore="true"
                      required={!presetId}
                    />
                  </label>
                  <label className="field-label">
                    Password
                    <input
                      className="glass-input"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={presetId ? "Stored securely on the server" : "Temporary WordPress password"}
                      autoComplete="current-password"
                      data-1p-ignore="true"
                      data-lpignore="true"
                      required={!presetId}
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
              </>
            ) : (
              <div className="glass-card signin-gate">
                <div className="signin-gate-icon" aria-hidden="true">
                  🔒
                </div>
                <h2 style={{ fontSize: "1.6rem", marginBottom: 10 }}>Sign in to generate a guidebook</h2>
                <p style={{ color: "var(--text-secondary)", fontSize: "0.98rem", lineHeight: 1.7, maxWidth: 560, margin: "0 auto 22px" }}>
                  Scans run in the cloud and are tied to your account, so you can track progress and resume the same guidebook
                  from any device.
                </p>
                <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setAuthModal(authNeedsSetup ? "setup" : "signin")}
                  >
                    {authNeedsSetup ? "Create owner account" : "Sign in"}
                  </button>
                  {authNeedsSetup && (
                    <button type="button" className="btn-secondary" onClick={() => setAuthModal("signin")}>
                      Sign in instead
                    </button>
                  )}
                </div>
              </div>
            )}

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

        <AuthModal
          open={authModal !== null}
          mode={authModal ?? "signin"}
          recoveryCode={pendingRecoveryCode}
          accountUsername={authUser?.username}
          onClose={() => {
            setAuthModal(null);
            setPendingRecoveryCode(null);
          }}
          onModeChange={setAuthModal}
          onSuccess={handleAuthSuccess}
        />
      </div>
    </main>
  );
}
