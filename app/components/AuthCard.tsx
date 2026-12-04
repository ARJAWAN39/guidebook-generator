"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatRecoveryCode,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  validateNewPassword,
  validateUsername,
} from "@/lib/scans/auth-input";

export type AuthUser = { id: string; username: string; role: "web_designer" | "admin" | "developer" };
export type AuthMode = "signin" | "setup" | "reset" | "change";

export interface AuthResult {
  user?: AuthUser;
  message: string;
}

interface AuthCardProps {
  mode: AuthMode;
  nextUrl?: string;
  recoveryCode?: string | null;
  accountUsername?: string;
  variant?: "modal" | "page";
  onModeChange?: (mode: AuthMode) => void;
  onSuccess?: (result: AuthResult) => void;
  onDone?: () => void;
}

const COPY = {
  signin: {
    title: "Sign in",
    subtitle: "Enter your username and password.",
    submit: "Sign in",
    busy: "Signing in…",
  },
  setup: {
    title: "Create owner account",
    subtitle: "One-time setup for the workspace owner.",
    submit: "Create account",
    busy: "Creating account…",
  },
  reset: {
    title: "Reset password",
    subtitle: "Use your recovery key to set a new password.",
    submit: "Reset password",
    busy: "Resetting…",
  },
  change: {
    title: "Change password",
    subtitle: "Other signed-in devices will be logged out.",
    submit: "Update password",
    busy: "Updating…",
  },
} as const;

function defaultRoleDestination(role?: AuthUser["role"]): string {
  if (role) return "/dashboard";
  return "/scan";
}

function safeClientNextPath(next: string | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}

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
  if (status === 401) {
    return "Incorrect username or password. Check your credentials and try again.";
  }
  return message;
}

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 3l14 14M8.5 8.6a2.2 2.2 0 0 0 2.9 2.9M6.2 6.4C4.5 7.4 3.3 8.8 2.6 10c1.4 2.6 4.2 4.5 7.4 4.5 1.3 0 2.5-.3 3.6-.8M9.9 5.5c3.2 0 6 1.9 7.5 4.5-.5.9-1.2 1.8-2 2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M2.5 10c1.5-2.7 4.3-4.5 7.5-4.5s6 1.8 7.5 4.5c-1.5 2.7-4.3 4.5-7.5 4.5S4 12.7 2.5 10Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="10" cy="10" r="2.3" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export default function AuthCard({
  mode,
  nextUrl,
  recoveryCode,
  accountUsername,
  variant = "page",
  onModeChange,
  onSuccess,
  onDone,
}: AuthCardProps) {
  const router = useRouter();
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [remember, setRemember] = useState(true);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [issuedCode, setIssuedCode] = useState<string | null>(recoveryCode ?? null);
  const [signedInRole, setSignedInRole] = useState<AuthUser["role"] | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const inRecoveryStage = issuedCode !== null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (issuedCode) cardRef.current?.focus();
      else (usernameRef.current || cardRef.current)?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [issuedCode, mode]);

  const copyCode = useCallback(async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setCopied(true);
    } catch {
      const selection = window.getSelection();
      const node = document.querySelector(".sc-auth-code-val");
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
      "Shinjiru Guidebook Studio — Recovery Key",
      `Username: ${username.trim() || accountUsername || "(workspace owner)"}`,
      `Recovery key: ${issuedCode}`,
      "",
      "Keep this somewhere safe. It is shown once and is required to reset your password without server access.",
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
    }
    if (!password) return "Password is required";
    if (mode !== "signin") {
      const passwordError = validateNewPassword(password);
      if (passwordError) return passwordError;
    }
    if (mode === "reset" && !isValidRecoveryCode(recoveryInput)) {
      return "Enter your 20-character recovery key";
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
    setNotice(null);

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
        setError(
          friendlyError(data.error || "Authentication failed", response.status, response.headers.get("Retry-After")),
        );
        return;
      }

      if (data.recoveryCode) {
        setIssuedCode(data.recoveryCode);
        setSignedInRole(data.user?.role);
        setSaved(false);
        setCopied(false);
        setPassword("");
        setConfirmPassword("");
        setRecoveryInput("");
        setCurrentPassword("");
        if (data.user) {
          onSuccess?.({
            user: data.user,
            message:
              mode === "reset"
                ? "Password reset — all devices were signed out."
                : "Owner account created.",
          });
        }
        return;
      }

      const successMessage =
        mode === "change" ? "Password updated — other devices were signed out." : "Signed in.";
      onSuccess?.({ user: data.user, message: successMessage });

      if (variant === "modal") {
        onDone?.();
        return;
      }

      if (mode === "change") {
        setCurrentPassword("");
        setPassword("");
        setConfirmPassword("");
        setNotice(successMessage);
        router.refresh();
        return;
      }

      const target = safeClientNextPath(nextUrl, defaultRoleDestination(data.user?.role));
      router.replace(target);
      router.refresh();
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinueAfterRecovery = () => {
    if (onDone) {
      onDone();
      return;
    }
    if (mode === "reset") {
      router.replace(signedInRole ? defaultRoleDestination(signedInRole) : "/login");
    } else {
      router.replace(signedInRole ? defaultRoleDestination(signedInRole) : "/dashboard");
    }
    router.refresh();
  };

  const copy = COPY[mode];
  const submitLabel = submitting ? copy.busy : copy.submit;
  const displayUsername = username.trim() || accountUsername || "";
  const credentialError = mode === "signin" && error !== null;
  const HeadingTag = variant === "page" ? "h1" : "h2";

  const pwOk = validateNewPassword(password) === null;
  const pwMatch = password.length > 0 && password === confirmPassword;
  const codeOk = isValidRecoveryCode(recoveryInput);
  const setupUsernameOk = validateUsername(username) === null;

  return (
    <div
      ref={cardRef}
      className={`sc-auth-card${variant === "modal" ? " is-modal" : ""}`}
      role={variant === "modal" ? "dialog" : undefined}
      aria-modal={variant === "modal" ? true : undefined}
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      {inRecoveryStage ? (
        <div className="sc-auth-recovery">
          <div className="sc-auth-badge is-ok">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <span>One-time recovery key</span>
          </div>

          <HeadingTag id={titleId} className="sc-auth-title">
            Save your recovery key
          </HeadingTag>
          <p className="sc-auth-subtitle">
            Shown once and never stored in plain text. You will need it if you ever reset your password.
          </p>

          {displayUsername && (
            <div className="sc-auth-account-pill">
              Account <strong>@{displayUsername}</strong>
            </div>
          )}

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

          <label className="sc-confirm-check">
            <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
            <span>I have saved this recovery key somewhere safe</span>
          </label>

          <button
            type="button"
            className="sc-auth-submit"
            disabled={!saved}
            onClick={handleContinueAfterRecovery}
          >
            <span>Continue to workspace</span>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="sc-auth-form">
          {variant === "modal" && (
            <div className="sc-auth-modal-brand">
              <Image
                src="/brand/shinjiru-logo.png"
                alt="Shinjiru"
                width={679}
                height={246}
                className="sc-brand-logo"
                priority
              />
            </div>
          )}

          {(mode === "signin" || mode === "reset") && (
            <nav className="sc-auth-tabs" aria-label="Authentication mode">
              {onModeChange ? (
                <>
                  <button
                    type="button"
                    className={`sc-auth-tab ${mode === "signin" ? "active" : ""}`}
                    onClick={() => onModeChange("signin")}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    className={`sc-auth-tab ${mode === "reset" ? "active" : ""}`}
                    onClick={() => onModeChange("reset")}
                  >
                    Reset password
                  </button>
                </>
              ) : (
                <>
                  <Link href="/login" className={`sc-auth-tab ${mode === "signin" ? "active" : ""}`}>
                    Sign in
                  </Link>
                  <Link href="/reset-password" className={`sc-auth-tab ${mode === "reset" ? "active" : ""}`}>
                    Reset password
                  </Link>
                </>
              )}
            </nav>
          )}

          {mode === "setup" && (
            <div className="sc-auth-badge">
              <span>Initial Workspace Setup</span>
            </div>
          )}

          <div className="sc-auth-head">
            <HeadingTag id={titleId} className="sc-auth-title">
              {copy.title}
            </HeadingTag>
            <p className="sc-auth-subtitle">{copy.subtitle}</p>
          </div>

          {notice && (
            <div className="sc-auth-alert is-ok" role="status">
              {notice}
            </div>
          )}

          {error && (
            <div id={mode === "signin" ? "signin-error" : undefined} className="sc-auth-alert is-err" role="alert">
              {error}
            </div>
          )}

          {mode !== "change" && (
            <div className="sc-auth-field">
              <label htmlFor="auth-username" className="sc-auth-label">
                Username
              </label>
              <input
                id="auth-username"
                ref={usernameRef}
                className="sc-auth-input"
                type="text"
                name="username"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setError(null);
                }}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="e.g. faiz"
                aria-invalid={credentialError || undefined}
                aria-describedby={credentialError ? "signin-error" : undefined}
                required
              />
            </div>
          )}

          {mode === "change" && (
            <div className="sc-auth-field">
              <div className="sc-auth-label-row">
                <label htmlFor="auth-current-password" className="sc-auth-label">
                  Current password
                </label>
                <button
                  type="button"
                  className="sc-inline-action is-muted"
                  onClick={() => setShowCurrentPassword((v) => !v)}
                >
                  {showCurrentPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="auth-current-password"
                className="sc-auth-input"
                type={showCurrentPassword ? "text" : "password"}
                name="current-password"
                value={currentPassword}
                onChange={(event) => {
                  setCurrentPassword(event.target.value);
                  setError(null);
                }}
                autoComplete="current-password"
                placeholder="Enter current password"
                required
              />
            </div>
          )}

          {mode === "reset" && (
            <div className="sc-auth-field">
              <label htmlFor="auth-recovery-code" className="sc-auth-label">
                Recovery key
              </label>
              <input
                id="auth-recovery-code"
                className="sc-auth-input is-mono"
                type="text"
                name="recovery-code"
                value={recoveryInput}
                onChange={(event) => {
                  setRecoveryInput(event.target.value);
                  setError(null);
                }}
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                required
              />
              <span className="sc-auth-micro">20-character key, hyphens optional.</span>
            </div>
          )}

          <div className="sc-auth-field">
            <label htmlFor="auth-password" className="sc-auth-label">
              {mode === "signin" ? "Password" : "New password"}
            </label>
            <div className="sc-auth-input-wrap">
              <input
                id="auth-password"
                className="sc-auth-input has-toggle"
                type={showPassword ? "text" : "password"}
                name={mode === "signin" ? "password" : "new-password"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
                placeholder={mode === "signin" ? "Enter your password" : "At least 12 characters"}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                aria-invalid={credentialError || undefined}
                aria-describedby={credentialError ? "signin-error" : undefined}
                required
              />
              <button
                type="button"
                className="sc-auth-eye"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                <EyeIcon visible={showPassword} />
              </button>
            </div>
          </div>

          {(mode === "setup" || mode === "reset" || mode === "change") && (
            <div className="sc-auth-field">
              <label htmlFor="auth-confirm-password" className="sc-auth-label">
                Confirm password
              </label>
              <input
                id="auth-confirm-password"
                className="sc-auth-input"
                type={showPassword ? "text" : "password"}
                name="confirm-password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  setError(null);
                }}
                placeholder="Re-enter password"
                autoComplete="new-password"
                required
              />
              {(password.length > 0 || confirmPassword.length > 0 || (mode === "reset" && recoveryInput.length > 0)) && (
                <div className="sc-rule-pills" aria-live="polite">
                  {mode === "setup" && username.length > 0 && (
                    <span className={`sc-rule-pill ${setupUsernameOk ? "is-pass" : ""}`}>
                      {setupUsernameOk ? "✓" : "○"} Username
                    </span>
                  )}
                  {mode === "reset" && recoveryInput.length > 0 && (
                    <span className={`sc-rule-pill ${codeOk ? "is-pass" : ""}`}>
                      {codeOk ? "✓" : "○"} 20-char key
                    </span>
                  )}
                  <span className={`sc-rule-pill ${pwOk ? "is-pass" : ""}`}>
                    {pwOk ? "✓" : "○"} {password.length}/12+ chars
                  </span>
                  {confirmPassword.length > 0 && (
                    <span className={`sc-rule-pill ${pwMatch ? "is-pass" : ""}`}>
                      {pwMatch ? "✓" : "○"} Matches
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === "signin" && (
            <div className="sc-auth-row">
              <label className="sc-auth-check">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                <span>Keep me signed in</span>
              </label>
            </div>
          )}

          <button type="submit" className="sc-auth-submit" disabled={submitting}>
            <span>{submitLabel}</span>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {mode === "reset" && (
            <p className="sc-auth-quiet-note">
              Lost your key? Ask an administrator to reset it from Team.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
