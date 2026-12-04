"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatRecoveryCode } from "@/lib/scans/auth-input";
import type { DashboardRole, DashboardUser } from "@/lib/scans/db";

const roleLabel: Record<DashboardRole, string> = {
  web_designer: "Web designer",
  admin: "Administrator",
  developer: "Developer",
};

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function generateStrongPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$";
  let out = "";
  const arr = new Uint32Array(14);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
    return out;
  }
  for (let i = 0; i < 14; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export default function TeamMemberCreateForm({ actor }: { actor: DashboardUser }) {
  const router = useRouter();
  const isDeveloper = actor.role === "developer";
  const allowedRoles: DashboardRole[] = isDeveloper
    ? ["web_designer", "admin", "developer"]
    : ["web_designer", "admin"];

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<DashboardRole>("web_designer");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    username: string;
    role: DashboardRole;
    recoveryCode: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setCopied(false);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, role }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        recoveryCode?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to create user");

      setCreatedResult({
        username: username.trim(),
        role,
        recoveryCode: data.recoveryCode || "",
      });
      setUsername("");
      setPassword("");
      setRole("web_designer");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Creation failed");
    } finally {
      setSubmitting(false);
    }
  };

  const copyCode = async () => {
    if (!createdResult?.recoveryCode) return;
    try {
      await navigator.clipboard.writeText(createdResult.recoveryCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="sc-dash-flow">
      <section className="sc-vitals-ribbon" aria-label="Add team member">
        <div className="sc-context-head">
          <h2 className="sc-context-title">Add team member</h2>
          <p className="sc-context-meta">
            Create a designer or administrator account with a one-time emergency recovery code
          </p>
        </div>
        <Link href="/team" className="sc-pill-btn">
          ← Back to team
        </Link>
      </section>

      <div className="sc-team-create-wrap">
        <section className="sc-passport-card sc-team-create-card">
          <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
            <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
          </svg>

          {error && (
            <div className="sc-team-notice is-err" role="alert">
              <span>{error}</span>
            </div>
          )}

          {createdResult ? (
            <div className="sc-passport-inner">
              <div className="sc-passport-head">
                <span className="sc-passport-label">Pass issued</span>
                <span className="sc-status-chip chip-ok">
                  {roleLabel[createdResult.role]}
                </span>
              </div>

              <div className="sc-recovery-panel">
                <strong>{formatDisplayName(createdResult.username)} is ready</strong>
                <p>Share this one-time emergency recovery code securely with the account owner:</p>
                {createdResult.recoveryCode && (
                  <>
                    <div className="sc-recovery-mono">{formatRecoveryCode(createdResult.recoveryCode)}</div>
                    <button type="button" className="sc-pill-btn" onClick={() => void copyCode()}>
                      {copied ? "Copied to clipboard" : "Copy recovery code"}
                    </button>
                  </>
                )}
              </div>

              <div className="sc-passport-foot">
                <button type="button" className="sc-pill-btn" onClick={() => setCreatedResult(null)}>
                  Create another
                </button>
                <Link href="/team" className="sc-bezel-cta">
                  Done · View team
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="sc-passport-form">
              <div className="sc-passport-field">
                <label htmlFor="create-username">Username</label>
                <input
                  id="create-username"
                  type="text"
                  className="sc-passport-input"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. designer_ali"
                  minLength={3}
                />
              </div>

              <div className="sc-passport-field">
                <label htmlFor="create-password">
                  <span>Temporary password</span>
                  <span className="sc-label-actions">
                    <button
                      type="button"
                      className="sc-inline-action is-muted"
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      className="sc-inline-action"
                      onClick={() => {
                        setPassword(generateStrongPassword());
                        setShowPassword(true);
                      }}
                    >
                      Generate strong
                    </button>
                  </span>
                </label>
                <input
                  id="create-password"
                  type={showPassword ? "text" : "password"}
                  className="sc-passport-input"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                  minLength={12}
                />
              </div>

              <div>
                <span className="sc-passport-block-label">Access role</span>
                <div className={`sc-seg-roles cols-${allowedRoles.length}`}>
                  {allowedRoles.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`sc-seg-btn ${role === r ? "active" : ""}`}
                      onClick={() => setRole(r)}
                    >
                      {roleLabel[r]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sc-passport-foot">
                <Link href="/team" className="sc-pill-btn">
                  Cancel
                </Link>
                <button type="submit" className="sc-bezel-cta" disabled={submitting}>
                  {submitting ? "Creating account…" : "Create account"}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
