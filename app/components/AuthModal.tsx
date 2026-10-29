"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  formatRecoveryCode,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  validateNewPassword,
  validateUsername,
} from "@/lib/scans/auth-input";

export type AuthUser = { id: string; username: string };
export type AuthMode = "signin" | "setup" | "reset" | "change";

export interface AuthResult {
  user?: AuthUser;
  message: string;
}

interface AuthModalProps {
  open: boolean;
  mode: AuthMode;
  /** When set, the dialog opens on the one-time recovery-code screen. */
  recoveryCode?: string | null;
  /** Username shown on the recovery screen when the form state is empty. */
  accountUsername?: string;
  onClose: () => void;
  onModeChange: (mode: AuthMode) => void;
  onSuccess: (result: AuthResult) => void;
}

const COPY = {
  signin: {
    title: "Welcome back",
    subtitle: "Sign in to generate and resume guidebooks.",
    submit: "Sign in",
    busy: "Signing in…",
  },
  setup: {
    title: "Create your owner account",
    subtitle: "First run — this account is the only dashboard owner.",
    submit: "Create account",
    busy: "Creating account…",
  },
  reset: {
    title: "Reset your password",
    subtitle: "Enter your username and the recovery code you saved.",
    submit: "Reset password",
    busy: "Resetting…",
  },
  change: {
    title: "Change password",
    subtitle: "Update your dashboard password. Other devices will be signed out.",
    submit: "Update password",
    busy: "Updating…",
  },
} as const;

function friendlyError(message: string, status: number, retryAfter: string | null): string {
  if (status === 429) {
    const seconds = Number(retryAfter);
    const wait =
      Number.isFinite(seconds) && seconds > 0
        ? seconds >= 60
          ? `${Math.ceil(seconds / 60)} min`
          : `${Math.round(seconds)}s`
        : "a few minutes";
    return `Too many attempts — try again in ${wait}.`;
  }
  return message;
}

type AuthDialogProps = Omit<AuthModalProps, "open">;

/**
 * Mount only while open. Remounting on mode/code changes gives every stage a
 * clean form without resetting state from an effect.
 */
export default function AuthModal(props: AuthModalProps) {
  if (!props.open) return null;
  return (
    <AuthDialog
      key={`${props.mode}:${props.recoveryCode ?? ""}`}
      mode={props.mode}
      recoveryCode={props.recoveryCode}
      accountUsername={props.accountUsername}
      onClose={props.onClose}
      onModeChange={props.onModeChange}
      onSuccess={props.onSuccess}
    />
  );
}

function AuthDialog({
  mode,
  recoveryCode,
  accountUsername,
  onClose,
  onModeChange,
  onSuccess,
}: AuthDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [issuedCode, setIssuedCode] = useState<string | null>(recoveryCode ?? null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const inRecoveryStage = issuedCode !== null;
  const requiredSetup = mode === "setup";
  const canDismiss = !requiredSetup && !inRecoveryStage;

  // Scroll lock while the dialog is mounted.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Return focus to whatever opened the dialog.
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    return () => {
      if (trigger && typeof trigger.focus === "function") trigger.focus();
    };
  }, []);

  // Move focus into the dialog as it mounts and between stages.
  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (issuedCode) dialogRef.current?.focus();
      else (usernameRef.current || dialogRef.current)?.focus();
    }, 30);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [issuedCode, mode]);

  const copyCode = useCallback(async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setCopied(true);
    } catch {
      // Clipboard API can be unavailable on insecure origins; select the text instead.
      const selection = window.getSelection();
      const node = document.querySelector(".recovery-code-value");
      if (selection && node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }, [issuedCode]);

  const downloadCode = useCallback(() => {
    if (!issuedCode) return;
    const body = [
      "Guidebook dashboard recovery code",
      `Username: ${username.trim() || accountUsername || "(dashboard owner)"}`,
      `Recovery code: ${issuedCode}`,
      "",
      "Keep this somewhere safe. It is the only way to reset the password without server access.",
    ].join("\n");
    const url = URL.createObjectURL(new Blob([body], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "guidebook-recovery-code.txt";
    link.click();
    URL.revokeObjectURL(url);
  }, [accountUsername, issuedCode, username]);

  const validate = useCallback((): string | null => {
    if (mode === "change") {
      if (!currentPassword) return "Current password is required";
    } else {
      if (mode === "setup") {
        const usernameError = validateUsername(username);
        if (usernameError) return usernameError;
      } else if (!username.trim()) {
        return "Username is required";
      }
      if (!password) return "Password is required";
      if (mode !== "signin") {
        const passwordError = validateNewPassword(password);
        if (passwordError) return passwordError;
      }
    }
    if (mode === "reset" && !isValidRecoveryCode(recoveryInput)) {
      return "Enter the 20-character recovery code";
    }
    if ((mode === "setup" || mode === "reset" || mode === "change") && password !== confirmPassword) {
      return "Passwords do not match";
    }
    return null;
  }, [confirmPassword, currentPassword, mode, password, recoveryInput, username]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        mode === "signin"
          ? "/api/auth/login"
          : mode === "setup"
            ? "/api/auth/register"
            : mode === "reset"
              ? "/api/auth/reset"
              : "/api/auth/password";
      const payload =
        mode === "change"
          ? { currentPassword, newPassword: password }
          : mode === "reset"
            ? {
                username: username.trim(),
                recoveryCode: normalizeRecoveryCode(recoveryInput),
                newPassword: password,
                remember,
              }
            : { username: username.trim(), password, remember };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        user?: AuthUser;
        recoveryCode?: string;
      };

      if (!response.ok) {
        setError(friendlyError(data.error || "Authentication failed", response.status, response.headers.get("Retry-After")));
        return;
      }

      if (data.recoveryCode) {
        setIssuedCode(data.recoveryCode);
        setSaved(false);
        setCopied(false);
        setPassword("");
        setConfirmPassword("");
        setRecoveryInput("");
        setCurrentPassword("");
        if (data.user) {
          onSuccess({
            user: data.user,
            message:
              mode === "reset"
                ? "Password reset — all devices were signed out."
                : "Owner account created.",
          });
        }
        return;
      }

      onSuccess({
        user: data.user,
        message: mode === "change" ? "Password updated — other devices were signed out." : "Signed in.",
      });
      onClose();
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && canDismiss) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const copy = COPY[mode];
  const submitLabel = submitting ? copy.busy : copy.submit;
  const displayUsername = username.trim() || accountUsername || "";

  return (
    <div
      className="auth-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && canDismiss) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <div className="auth-modal-glow" aria-hidden="true" />

        {!canDismiss && (
          <button type="button" className="auth-close" disabled aria-hidden="true" tabIndex={-1}>
            ✕
          </button>
        )}
        {canDismiss && (
          <button type="button" className="auth-close" onClick={onClose} aria-label="Close sign-in dialog">
            ✕
          </button>
        )}

        {inRecoveryStage ? (
          <div className="auth-recovery">
            <div className="auth-brand">
              <span className="auth-brand-icon" aria-hidden="true">
                🔑
              </span>
              <span className="auth-brand-text">Guidebook Evidence</span>
            </div>
            <h2 id={titleId} className="auth-title">
              Save your recovery code
            </h2>
            <p className="auth-subtitle">
              This is the only way to reset your password without server access. It is shown once and never again.
            </p>
            {displayUsername && <p className="auth-hint">Account: {displayUsername}</p>}
            <div className="recovery-code">
              <span className="recovery-code-value">{formatRecoveryCode(issuedCode)}</span>
            </div>
            <div className="recovery-actions">
              <button type="button" className="btn-secondary" onClick={() => void copyCode()}>
                {copied ? "✓ Copied" : "Copy code"}
              </button>
              <button type="button" className="btn-secondary" onClick={downloadCode}>
                Download .txt
              </button>
            </div>
            <p className="auth-hint warning">
              Store it in a password manager or a safe place outside this browser. Losing it means using the server-side reset
              script.
            </p>
            <label className="auth-check">
              <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
              <span>I have saved this code somewhere safe</span>
            </label>
            <button type="button" className="btn-primary auth-submit" disabled={!saved} onClick={onClose}>
              Continue
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <div className="auth-brand">
              <span className="auth-brand-icon" aria-hidden="true">
                {mode === "setup" ? "🛡️" : mode === "reset" ? "🔑" : "🔐"}
              </span>
              <span className="auth-brand-text">Guidebook Evidence</span>
            </div>

            <h2 id={titleId} className="auth-title">
              {copy.title}
            </h2>
            <p className="auth-subtitle">{copy.subtitle}</p>

            {error && (
              <div className="auth-error" role="alert">
                {error}
              </div>
            )}

            {mode !== "change" && (
              <label className="auth-field">
                <span>Username</span>
                <input
                  ref={usernameRef}
                  className="glass-input"
                  type="text"
                  name="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="your-username"
                  required
                />
              </label>
            )}

            {mode === "change" && (
              <label className="auth-field">
                <span>Current password</span>
                <input
                  className="glass-input"
                  type="password"
                  name="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
            )}

            {mode === "reset" && (
              <label className="auth-field">
                <span>Recovery code</span>
                <input
                  className="glass-input auth-code-input"
                  type="text"
                  name="recovery-code"
                  value={recoveryInput}
                  onChange={(event) => setRecoveryInput(event.target.value)}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                  required
                />
              </label>
            )}

            <label className="auth-field">
              <span>{mode === "change" ? "New password" : "Password"}</span>
              <div className="input-affix">
                <input
                  className="glass-input"
                  type={showPassword ? "text" : "password"}
                  name={mode === "signin" ? "password" : "new-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </label>

            {(mode === "setup" || mode === "reset" || mode === "change") && (
              <>
                <label className="auth-field">
                  <span>Confirm {mode === "change" ? "new password" : "password"}</span>
                  <input
                    className="glass-input"
                    type={showPassword ? "text" : "password"}
                    name="confirm-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <p className="auth-hint">Use at least 12 characters. A passphrase works well.</p>
              </>
            )}

            {mode === "signin" && (
              <div className="auth-row">
                <label className="auth-check">
                  <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                  <span>Keep me signed in for 30 days</span>
                </label>
                <button type="button" className="auth-link" onClick={() => onModeChange("reset")}>
                  Forgot password?
                </button>
              </div>
            )}

            {mode === "reset" && (
              <div className="auth-row">
                <span className="auth-hint">Codes are case-insensitive.</span>
                <button type="button" className="auth-link" onClick={() => onModeChange("signin")}>
                  Back to sign in
                </button>
              </div>
            )}

            <button type="submit" className="btn-primary auth-submit" disabled={submitting}>
              {submitting && <span className="spinner" aria-hidden="true" />}
              {submitLabel}
            </button>

            <p className="auth-hint auth-secure">
              🔒 Secure session · HttpOnly cookie · single-owner dashboard
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
