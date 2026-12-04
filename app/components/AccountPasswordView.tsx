"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthUser } from "./AuthCard";
import {
  formatRecoveryCode,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  validateNewPassword,
} from "@/lib/scans/auth-input";

const ROLE_LABEL: Record<AuthUser["role"], string> = {
  web_designer: "Web Designer",
  admin: "Administrator",
  developer: "Developer",
};

type PasswordMode = "current" | "recovery";

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function generateStrongPassword(length = 16): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
  const bytes = new Uint32Array(length);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * chars.length);
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function evaluateStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string; hasVariety: boolean } {
  if (!pw) return { score: 0, label: "", hasVariety: false };
  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasNum = /\d/.test(pw);
  const hasSym = /[^A-Za-z0-9]/.test(pw);
  const classes = [hasLower, hasUpper, hasNum, hasSym].filter(Boolean).length;
  const hasVariety = classes >= 3;

  if (pw.length < 8) return { score: 1, label: "Too short", hasVariety };
  if (pw.length < 12) return { score: 2, label: "Under 12 chars", hasVariety };
  if (classes >= 3 && pw.length >= 14) return { score: 4, label: "Strong", hasVariety };
  if (classes >= 2 || pw.length >= 16) return { score: 3, label: "Good", hasVariety };
  return { score: 2, label: "Fair", hasVariety };
}

export default function AccountPasswordView({ user }: { user: AuthUser }) {
  const router = useRouter();
  const displayName = formatDisplayName(user.username);

  // Password form mode & fields
  const [pwMode, setPwMode] = useState<PasswordMode>("current");
  const [currentPassword, setCurrentPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [updatingPw, setUpdatingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [confirmPwOpen, setConfirmPwOpen] = useState(false);

  // Recovery key state
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [issuedReason, setIssuedReason] = useState<"rotated" | "reset">("rotated");
  const [busyRecovery, setBusyRecovery] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [rotatePassword, setRotatePassword] = useState("");
  const [showRotatePassword, setShowRotatePassword] = useState(false);
  const [rotateAck, setRotateAck] = useState(false);
  const [rotateErr, setRotateErr] = useState<string | null>(null);

  // Floating toast notice
  const [toast, setToast] = useState<{
    id: number;
    type: "ok" | "err";
    title: string;
    detail?: string;
  } | null>(null);

  // Close modals on Escape
  useEffect(() => {
    if (!confirmRotateOpen && !confirmPwOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfirmRotateOpen(false);
        setRotatePassword("");
        setRotateAck(false);
        setRotateErr(null);
        setConfirmPwOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmPwOpen, confirmRotateOpen]);

  // Auto-dismiss success toast
  useEffect(() => {
    if (!toast || toast.type !== "ok") return;
    const t = window.setTimeout(() => setToast(null), 5500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const strength = evaluateStrength(newPassword);
  const pwValid = validateNewPassword(newPassword) === null;
  const pwMatches = newPassword.length > 0 && newPassword === confirmPassword;
  const pwDifferent = pwMode !== "current" || currentPassword.length === 0 || newPassword !== currentPassword;
  const codeValid = isValidRecoveryCode(recoveryInput);

  const canReviewPassword =
    !updatingPw &&
    pwValid &&
    pwMatches &&
    pwDifferent &&
    (pwMode === "current" ? currentPassword.length > 0 : codeValid);

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReviewPassword) return;
    setPwError(null);
    setConfirmPwOpen(true);
  };

  const executePasswordUpdate = async () => {
    setConfirmPwOpen(false);
    setUpdatingPw(true);
    setPwError(null);

    try {
      if (pwMode === "current") {
        const res = await fetch("/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not update password");

        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setShowCurrent(false);
        setShowNew(false);
        setToast({
          id: Date.now(),
          type: "ok",
          title: "Password updated",
          detail: "All other signed-in devices were signed out immediately.",
        });
        router.refresh();
      } else {
        const res = await fetch("/api/auth/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: user.username,
            recoveryCode: normalizeRecoveryCode(recoveryInput),
            newPassword,
            remember: true,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; recoveryCode?: string };
        if (!res.ok) throw new Error(data.error || "Could not reset password");

        setRecoveryInput("");
        setNewPassword("");
        setConfirmPassword("");
        setShowNew(false);
        if (data.recoveryCode) {
          setIssuedCode(data.recoveryCode);
          setIssuedReason("reset");
          setCopied(false);
        }
        setToast({
          id: Date.now(),
          type: "ok",
          title: "New password set via recovery key",
          detail: "All other sessions signed out and a fresh replacement key was issued.",
        });
        router.refresh();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update password";
      setPwError(msg);
      setToast({
        id: Date.now(),
        type: "err",
        title: "Password update failed",
        detail: msg,
      });
    } finally {
      setUpdatingPw(false);
    }
  };

  const executeRotateRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotateAck || !rotatePassword || busyRecovery) return;
    setBusyRecovery(true);
    setRotateErr(null);
    setCopied(false);

    try {
      const res = await fetch("/api/auth/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: rotatePassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; recoveryCode?: string };
      if (!res.ok || !data.recoveryCode) {
        throw new Error(data.error || "Could not generate a recovery key");
      }
      setIssuedCode(data.recoveryCode);
      setIssuedReason("rotated");
      setConfirmRotateOpen(false);
      setRotatePassword("");
      setRotateAck(false);
      setShowRotatePassword(false);
      setToast({
        id: Date.now(),
        type: "ok",
        title: "New recovery key issued",
        detail: "Your previous recovery key is invalidated. Save this key offline now.",
      });
    } catch (reason) {
      setRotateErr(reason instanceof Error ? reason.message : "Could not generate a recovery key");
    } finally {
      setBusyRecovery(false);
    }
  };

  const copyCode = async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const downloadCode = () => {
    if (!issuedCode) return;
    const body = [
      "Shinjiru Guidebook Studio — Emergency Recovery Key",
      `Username: ${user.username}`,
      `Recovery key: ${issuedCode}`,
      "",
      "Keep this somewhere safe outside this browser. It replaces any earlier recovery key.",
    ].join("\n");
    const url = URL.createObjectURL(new Blob([body], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `guidebook-recovery-${user.username}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="sc-dash-flow">
      {/* ================= BAND 1: CLEAN HEADER ================= */}
      <section className="sc-vitals-ribbon" aria-label="Account security overview">
        <div className="sc-context-head">
          <h2 className="sc-context-title">Account security</h2>
          <p className="sc-context-meta">
            {displayName} (@{user.username}) · {ROLE_LABEL[user.role]}
          </p>
        </div>
      </section>

      {/* ================= BAND 2: 2-COL PASSWORD + RECOVERY STUDIO ================= */}
      <section className="sc-sec-split" aria-label="Password and recovery controls">
        {/* LEFT: CHANGE PASSWORD CARD */}
        <article className="sc-sec-card">
          <div className="sc-sec-card-head">
            <span className="sc-sec-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="3" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </span>
            <div>
              <h3>Change password</h3>
              <p>Other signed-in devices will be logged out.</p>
            </div>
          </div>

          <div className="sc-auth-tabs sc-sec-tabs" role="tablist" aria-label="Verification method">
            <button
              type="button"
              role="tab"
              aria-selected={pwMode === "current"}
              className={`sc-auth-tab ${pwMode === "current" ? "active" : ""}`}
              onClick={() => {
                setPwMode("current");
                setPwError(null);
              }}
            >
              Current password
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pwMode === "recovery"}
              className={`sc-auth-tab ${pwMode === "recovery" ? "active" : ""}`}
              onClick={() => {
                setPwMode("recovery");
                setPwError(null);
              }}
            >
              Recovery key
            </button>
          </div>

          <form onSubmit={handlePasswordSubmit} noValidate className="sc-sec-form">
            {pwError && (
              <div className="sc-auth-alert is-err" role="alert">
                {pwError}
              </div>
            )}

            {pwMode === "current" ? (
              <div className="sc-auth-field">
                <div className="sc-auth-label-row">
                  <label htmlFor="sec-current-pw" className="sc-auth-label">
                    Current password
                  </label>
                  <button
                    type="button"
                    className="sc-inline-action is-muted"
                    onClick={() => setShowCurrent((v) => !v)}
                  >
                    {showCurrent ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="sec-current-pw"
                  className="sc-auth-input"
                  type={showCurrent ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setPwError(null);
                  }}
                  autoComplete="current-password"
                  placeholder="Enter your current password"
                  required
                />
              </div>
            ) : (
              <div className="sc-auth-field">
                <label htmlFor="sec-recovery-key" className="sc-auth-label">
                  Saved recovery key
                </label>
                <input
                  id="sec-recovery-key"
                  className="sc-auth-input is-mono"
                  type="text"
                  value={recoveryInput}
                  onChange={(e) => {
                    setRecoveryInput(e.target.value);
                    setPwError(null);
                  }}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                  required
                />
                <span className="sc-auth-micro">
                  Using your recovery key sets a new password and immediately issues a replacement key.
                </span>
              </div>
            )}

            <div className="sc-auth-field">
              <div className="sc-auth-label-row">
                <label htmlFor="sec-new-pw" className="sc-auth-label">
                  New password
                </label>
                <span className="sc-label-actions">
                  <button
                    type="button"
                    className="sc-inline-action is-muted"
                    onClick={() => setShowNew((v) => !v)}
                  >
                    {showNew ? "Hide" : "Show"}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="sc-inline-action"
                    onClick={() => {
                      const generated = generateStrongPassword(16);
                      setNewPassword(generated);
                      setConfirmPassword(generated);
                      setShowNew(true);
                      setPwError(null);
                    }}
                  >
                    Generate strong
                  </button>
                </span>
              </div>
              <input
                id="sec-new-pw"
                className="sc-auth-input"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPwError(null);
                }}
                autoComplete="new-password"
                placeholder="Minimum 12 characters"
                required
              />

              {newPassword.length > 0 && (
                <div className="sc-strength-row" aria-live="polite">
                  <div className="sc-strength-bars" aria-hidden="true">
                    {[1, 2, 3, 4].map((step) => (
                      <span
                        key={step}
                        className={`sc-strength-bar ${strength.score >= step ? `is-lvl-${strength.score}` : ""}`}
                      />
                    ))}
                  </div>
                  <span className={`sc-strength-label is-lvl-${strength.score}`}>{strength.label}</span>
                </div>
              )}
            </div>

            <div className="sc-auth-field">
              <label htmlFor="sec-confirm-pw" className="sc-auth-label">
                Confirm new password
              </label>
              <input
                id="sec-confirm-pw"
                className="sc-auth-input"
                type={showNew ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setPwError(null);
                }}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                required
              />
              {(newPassword.length > 0 || confirmPassword.length > 0) && (
                <div className="sc-rule-pills" aria-live="polite">
                  {pwMode === "recovery" && (
                    <span className={`sc-rule-pill ${codeValid ? "is-pass" : ""}`}>
                      {codeValid ? "✓" : "○"} 20-char key
                    </span>
                  )}
                  <span className={`sc-rule-pill ${pwValid ? "is-pass" : ""}`}>
                    {pwValid ? "✓" : "○"} {newPassword.length}/12+ chars
                  </span>
                  {confirmPassword.length > 0 && (
                    <span className={`sc-rule-pill ${pwMatches ? "is-pass" : ""}`}>
                      {pwMatches ? "✓" : "○"} Matches
                    </span>
                  )}
                  {pwMode === "current" && currentPassword.length > 0 && !pwDifferent && (
                    <span className="sc-rule-pill">○ Must differ from current</span>
                  )}
                </div>
              )}
            </div>

            <div className="sc-sec-actions">
              <button type="submit" className="sc-bezel-cta" disabled={!canReviewPassword}>
                {updatingPw ? "Updating…" : "Update password"}
              </button>
            </div>
          </form>
        </article>

        {/* RIGHT: NOTCHED PORCELAIN RECOVERY KEY CARD */}
        <aside className="sc-passport-card sc-sec-recovery" aria-labelledby="recovery-section-title">
          <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
            <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
          </svg>

          <div className="sc-sec-card-head">
            <span className="sc-sec-icon is-crimson" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="8" cy="15" r="4" />
                <path d="m10.85 12.15 8.15-8.15" />
                <path d="m17 6 3 3" />
                <path d="m14 9 3 3" />
              </svg>
            </span>
            <div>
              <h3 id="recovery-section-title">Recovery key</h3>
              <p>One-time backup key to reset your password if you ever get locked out.</p>
            </div>
          </div>

          {issuedCode ? (
            <div className="sc-sec-issued">
              <div className="sc-auth-badge is-ok">
                <span>{issuedReason === "reset" ? "Replacement key" : "Shown once — save now"}</span>
              </div>
              <div className="sc-auth-code-box">
                <code className="sc-auth-code-val">{formatRecoveryCode(issuedCode)}</code>
              </div>
              <div className="sc-auth-code-actions">
                <button type="button" className="sc-pill-btn" onClick={() => void copyCode()}>
                  {copied ? "Copied ✓" : "Copy key"}
                </button>
                <button type="button" className="sc-pill-btn" onClick={downloadCode}>
                  Download .txt
                </button>
              </div>
            </div>
          ) : (
            <div className="sc-sec-rotate-box">
              <p className="sc-sec-rotate-copy">
                Lost your saved key? Rotate to generate a fresh 20-character key — your previous key stops working immediately.
              </p>
              <button
                type="button"
                className="sc-pill-btn"
                disabled={busyRecovery}
                onClick={() => {
                  setRotatePassword("");
                  setRotateAck(false);
                  setRotateErr(null);
                  setShowRotatePassword(false);
                  setConfirmRotateOpen(true);
                }}
              >
                {busyRecovery ? "Rotating…" : "Rotate recovery key"}
              </button>
            </div>
          )}
        </aside>
      </section>

      {/* FLOATING FROSTED PORCELAIN TOAST */}
      {toast && (
        <div
          key={toast.id}
          className={`sc-team-notice ${toast.type === "err" ? "is-err" : "is-ok"}`}
          role={toast.type === "err" ? "alert" : "status"}
          aria-live="polite"
        >
          <span className="sc-notice-badge" aria-hidden="true">
            {toast.type === "err" ? (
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
            <strong className="sc-notice-title">{toast.title}</strong>
            {toast.detail && <span className="sc-notice-detail">{toast.detail}</span>}
          </div>
          <button
            type="button"
            className="sc-notice-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notice"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
          {toast.type === "ok" && <span className="sc-notice-timer" aria-hidden="true" />}
        </div>
      )}

      {/* CONFIRMATION POPUP BEFORE UPDATING PASSWORD */}
      {confirmPwOpen && (
        <div
          className="sc-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmPwOpen(false);
          }}
        >
          <div
            className="sc-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pw-confirm-title"
            aria-describedby="pw-confirm-desc"
          >
            <div className="sc-confirm-head">
              <span className="sc-confirm-badge" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="3" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <div className="sc-confirm-head-copy">
                <h3 id="pw-confirm-title">Confirm password update?</h3>
                <p id="pw-confirm-desc">
                  {pwMode === "current"
                    ? "Your password will be replaced immediately and all other signed-in devices will be logged out. This device stays signed in."
                    : "Your recovery key will be consumed to set this new password. All other devices will be signed out and a fresh replacement recovery key will be shown once."}
                </p>
              </div>
            </div>

            <div className="sc-confirm-actions">
              <button type="button" className="sc-pill-btn" onClick={() => setConfirmPwOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="sc-bezel-cta"
                disabled={updatingPw}
                onClick={() => void executePasswordUpdate()}
              >
                {updatingPw ? "Updating…" : "Update password"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP-UP VERIFICATION MODAL BEFORE ROTATING RECOVERY KEY */}
      {confirmRotateOpen && (
        <div
          className="sc-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyRecovery) {
              setConfirmRotateOpen(false);
              setRotatePassword("");
              setRotateAck(false);
              setRotateErr(null);
            }
          }}
        >
          <form
            className="sc-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="rotate-confirm-title"
            aria-describedby="rotate-confirm-desc"
            onSubmit={executeRotateRecovery}
          >
            <div className="sc-confirm-head">
              <span className="sc-confirm-badge is-danger" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </span>
              <div className="sc-confirm-head-copy">
                <h3 id="rotate-confirm-title">Verify identity to rotate key</h3>
                <p id="rotate-confirm-desc">
                  Enter your current password to replace your recovery key. Your previous key will stop working immediately.
                </p>
              </div>
            </div>

            {rotateErr && (
              <div className="sc-auth-alert is-err" role="alert" style={{ marginBottom: 0 }}>
                {rotateErr}
              </div>
            )}

            <div className="sc-auth-field" style={{ marginBottom: 0 }}>
              <div className="sc-auth-label-row">
                <label htmlFor="rotate-verify-pw" className="sc-auth-label">
                  Current password
                </label>
                <button
                  type="button"
                  className="sc-inline-action is-muted"
                  onClick={() => setShowRotatePassword((v) => !v)}
                >
                  {showRotatePassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="rotate-verify-pw"
                className="sc-auth-input"
                type={showRotatePassword ? "text" : "password"}
                value={rotatePassword}
                onChange={(e) => {
                  setRotatePassword(e.target.value);
                  setRotateErr(null);
                }}
                autoComplete="current-password"
                placeholder="Confirm your current password"
                autoFocus
                required
              />
            </div>

            <label className="sc-confirm-check">
              <input
                type="checkbox"
                checked={rotateAck}
                onChange={(e) => setRotateAck(e.target.checked)}
              />
              <span>I understand my previous recovery key will be permanently invalidated</span>
            </label>

            <div className="sc-confirm-actions">
              <button
                type="button"
                className="sc-pill-btn"
                disabled={busyRecovery}
                onClick={() => {
                  setConfirmRotateOpen(false);
                  setRotatePassword("");
                  setRotateAck(false);
                  setRotateErr(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="sc-bezel-cta"
                disabled={!rotateAck || !rotatePassword || busyRecovery}
              >
                {busyRecovery ? "Verifying…" : "Generate new key"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
