"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  formatRecoveryCode,
  MIN_PASSWORD_LENGTH,
  validateNewPassword,
  validateUsername,
} from "@/lib/scans/auth-input";
import type { DashboardRole, DashboardUser, ManagedDashboardUser } from "@/lib/scans/db";

const roleLabel: Record<DashboardRole, string> = {
  web_designer: "Web designer",
  admin: "Administrator",
  developer: "Developer",
};

type TeamFilter = "all" | "web_designer" | "admin" | "developer" | "disabled";
type PassportMode = "inspect" | "invite" | "created";

type PendingConfirm =
  | {
      kind: "role";
      user: ManagedDashboardUser;
      nextRole: DashboardRole;
    }
  | {
      kind: "toggle";
      user: ManagedDashboardUser;
      nextActive: boolean;
    }
  | {
      kind: "create_admin";
      username: string;
      role: DashboardRole;
    }
  | {
      kind: "reset_key";
      user: ManagedDashboardUser;
    }
  | {
      kind: "remove";
      user: ManagedDashboardUser;
    };

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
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

function CheckIcon({ allowed }: { allowed: boolean }) {
  return (
    <span className={`sc-perm-ico ${allowed ? "is-on" : "is-off"}`} aria-hidden="true">
      {allowed ? (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
        </svg>
      ) : (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4.5 8h7" />
        </svg>
      )}
    </span>
  );
}

function ShieldIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export default function TeamAccessView({
  actor,
  initialUsers,
}: {
  actor: DashboardUser;
  initialUsers: ManagedDashboardUser[];
}) {
  const router = useRouter();
  const isDeveloper = actor.role === "developer";
  const allowedRoles: DashboardRole[] = isDeveloper
    ? ["web_designer", "admin", "developer"]
    : ["web_designer", "admin"];

  const [users, setUsers] = useState<ManagedDashboardUser[]>(initialUsers);
  const [filter, setFilter] = useState<TeamFilter>("all");
  const [search, setSearch] = useState("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    id: number;
    type: "ok" | "err";
    title: string;
    detail?: string;
  } | null>(null);

  // Confirmation modal state
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [ackChecked, setAckChecked] = useState(false);

  const visibleUsers = useMemo(
    () => (isDeveloper ? users : users.filter((u) => u.role !== "developer")),
    [isDeveloper, users],
  );

  const defaultSelectedId = useMemo(() => {
    const other = visibleUsers.find((u) => u.id !== actor.id);
    return other?.id ?? visibleUsers[0]?.id ?? null;
  }, [actor.id, visibleUsers]);

  const [selectedId, setSelectedId] = useState<string | null>(defaultSelectedId);
  const [passportMode, setPassportMode] = useState<PassportMode>("inspect");

  // In-place Invite state
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [newRole, setNewRole] = useState<DashboardRole>("web_designer");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    username: string;
    role: DashboardRole;
    recoveryCode: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!pendingConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingConfirm(null);
        setAckChecked(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingConfirm]);

  // Auto-dismiss success notices after 5.5s
  useEffect(() => {
    if (!notice || notice.type !== "ok") return;
    const timer = window.setTimeout(() => setNotice(null), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const counts = useMemo(() => {
    let active = 0;
    let designers = 0;
    let admins = 0;
    let devs = 0;
    let disabled = 0;
    for (const u of visibleUsers) {
      if (u.active) active += 1;
      else disabled += 1;
      if (u.role === "web_designer") designers += 1;
      else if (u.role === "admin") admins += 1;
      else if (u.role === "developer") devs += 1;
    }
    return { total: visibleUsers.length, active, designers, admins, devs, disabled };
  }, [visibleUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleUsers.filter((u) => {
      if (filter === "web_designer" && u.role !== "web_designer") return false;
      if (filter === "admin" && u.role !== "admin") return false;
      if (filter === "developer" && u.role !== "developer") return false;
      if (filter === "disabled" && u.active) return false;
      if (q && !u.username.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [filter, search, visibleUsers]);

  const selectedUser = useMemo(
    () => visibleUsers.find((u) => u.id === selectedId) ?? visibleUsers[0] ?? null,
    [selectedId, visibleUsers],
  );

  const usernameError = newUsername.trim() ? validateUsername(newUsername) : null;
  const passwordError = newPassword ? validateNewPassword(newPassword) : null;
  const usernameOk = Boolean(newUsername.trim()) && usernameError === null;
  const passwordOk = Boolean(newPassword) && passwordError === null;
  const canSubmitNew = usernameOk && passwordOk && !creating;

  const executeUpdateUser = async (userId: string, patch: { role?: DashboardRole; active?: boolean }) => {
    setBusyUserId(userId);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; user?: ManagedDashboardUser };
      if (!res.ok) throw new Error(data.error || "Failed to update member");

      const target = users.find((u) => u.id === userId);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, ...patch, ...(data.user || {}) } : u)),
      );
      if (target) {
        const name = formatDisplayName(target.username);
        if (patch.role) {
          setNotice({
            id: Date.now(),
            type: "ok",
            title: `${name} updated to ${roleLabel[patch.role]}`,
            detail: "Active sessions signed out immediately.",
          });
        } else if (typeof patch.active === "boolean") {
          setNotice({
            id: Date.now(),
            type: "ok",
            title: patch.active ? `${name} access restored` : `${name} account disabled`,
            detail: patch.active
              ? "Member can sign in again with their assigned role."
              : "All active sessions signed out immediately.",
          });
        }
      }
      router.refresh();
    } catch (err) {
      setNotice({
        id: Date.now(),
        type: "err",
        title: "Couldn’t update member",
        detail: err instanceof Error ? err.message : "Update failed",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const executeCreateMember = async () => {
    setCreating(true);
    setCreateErr(null);
    setCopiedCode(false);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: newUsername, password: newPassword, role: newRole }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        recoveryCode?: string;
        user?: ManagedDashboardUser;
      };
      if (!res.ok) throw new Error(data.error || "Failed to create account");

      const createdUser: ManagedDashboardUser = data.user ?? {
        id: `temp-${Date.now()}`,
        username: newUsername.trim().toLowerCase(),
        role: newRole,
        active: true,
        createdAt: new Date().toISOString(),
      };
      setUsers((prev) => [...prev, createdUser]);
      setSelectedId(createdUser.id);
      setCreatedResult({
        username: createdUser.username,
        role: createdUser.role,
        recoveryCode: data.recoveryCode || "",
      });
      setNewUsername("");
      setNewPassword("");
      setShowPassword(false);
      setNewRole("web_designer");
      setPassportMode("created");
      router.refresh();
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : "Account creation failed");
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const uErr = validateUsername(newUsername);
    const pErr = validateNewPassword(newPassword);
    if (uErr || pErr) {
      setCreateErr(uErr || pErr);
      return;
    }
    if (newRole !== "web_designer") {
      setAckChecked(false);
      setPendingConfirm({ kind: "create_admin", username: newUsername.trim().toLowerCase(), role: newRole });
      return;
    }
    void executeCreateMember();
  };

  const openConfirm = (action: PendingConfirm) => {
    setAckChecked(false);
    setPendingConfirm(action);
  };

  const closeConfirm = () => {
    setPendingConfirm(null);
    setAckChecked(false);
  };

  const confirmNeedsAck =
    pendingConfirm !== null &&
    ((pendingConfirm.kind === "role" && (pendingConfirm.nextRole !== "web_designer" || pendingConfirm.user.role !== "web_designer")) ||
      (pendingConfirm.kind === "toggle" && !pendingConfirm.nextActive) ||
      pendingConfirm.kind === "create_admin" ||
      pendingConfirm.kind === "reset_key" ||
      pendingConfirm.kind === "remove");

  const executeDeleteUser = async (targetUser: ManagedDashboardUser) => {
    setBusyUserId(targetUser.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not remove account");

      const remaining = users.filter((u) => u.id !== targetUser.id);
      setUsers(remaining);
      const nextVisible = isDeveloper ? remaining : remaining.filter((u) => u.role !== "developer");
      const nextSelected = nextVisible.find((u) => u.id !== actor.id) ?? nextVisible[0] ?? null;
      setSelectedId(nextSelected?.id ?? null);
      setPassportMode("inspect");
      setNotice({
        id: Date.now(),
        type: "ok",
        title: `${formatDisplayName(targetUser.username)} removed`,
        detail: "Account deleted. Any guidebooks they created remain in the workspace.",
      });
      router.refresh();
    } catch (err) {
      setNotice({
        id: Date.now(),
        type: "err",
        title: "Couldn’t remove account",
        detail: err instanceof Error ? err.message : "Delete failed",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const executeResetRecoveryKey = async (targetUser: ManagedDashboardUser) => {
    setBusyUserId(targetUser.id);
    setNotice(null);
    setCopiedCode(false);
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetRecoveryKey: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; recoveryCode?: string };
      if (!res.ok || !data.recoveryCode) {
        throw new Error(data.error || "Could not issue recovery key");
      }
      setCreatedResult({
        username: targetUser.username,
        role: targetUser.role,
        recoveryCode: data.recoveryCode,
      });
      setPassportMode("created");
      setNotice({
        id: Date.now(),
        type: "ok",
        title: `Recovery key reset for ${formatDisplayName(targetUser.username)}`,
        detail: "Active sessions signed out. Share the new one-time key securely.",
      });
      router.refresh();
    } catch (err) {
      setNotice({
        id: Date.now(),
        type: "err",
        title: "Couldn’t reset recovery key",
        detail: err instanceof Error ? err.message : "Reset failed",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    closeConfirm();
    if (action.kind === "role") {
      await executeUpdateUser(action.user.id, { role: action.nextRole });
    } else if (action.kind === "toggle") {
      await executeUpdateUser(action.user.id, { active: action.nextActive });
    } else if (action.kind === "create_admin") {
      await executeCreateMember();
    } else if (action.kind === "reset_key") {
      await executeResetRecoveryKey(action.user);
    } else if (action.kind === "remove") {
      await executeDeleteUser(action.user);
    }
  };

  const copyRecovery = async () => {
    if (!createdResult?.recoveryCode) return;
    try {
      await navigator.clipboard.writeText(createdResult.recoveryCode);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  const openInviteMode = () => {
    setCreateErr(null);
    setShowPassword(false);
    setPassportMode("invite");
  };

  return (
    <div className="sc-dash-flow">
      {/* ================= BAND 1: ARCHITECTURAL HEADER + PURE NUMERIC VITALS ================= */}
      <section className="sc-vitals-ribbon" aria-label="Team summary">
        <div className="sc-context-head">
          <h2 className="sc-context-title">Workspace team</h2>
          <p className="sc-context-meta">
            {isDeveloper
              ? "Manage operator roles, account status, and protected workspace access"
              : "Protected access directory for web designers and workspace administrators"}
          </p>
        </div>

        <div className="sc-vitals-strip cols-3">
          <div className="sc-vital-item">
            <span className="sc-vital-label">Active members</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.active}</strong>
              <span className="sc-vital-unit">of {counts.total}</span>
            </div>
            <span className="sc-vital-sub">
              {counts.disabled > 0 ? `${counts.disabled} suspended` : "All accounts active"}
            </span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Web designers</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.designers}</strong>
            </div>
            <span className="sc-vital-sub">Capture &amp; export client PDFs</span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Administrators</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{counts.admins}</strong>
            </div>
            <span className="sc-vital-sub">
              {isDeveloper && counts.devs > 0
                ? `+ ${counts.devs} developer${counts.devs === 1 ? "" : "s"}`
                : "Workspace & team control"}
            </span>
          </div>
        </div>
      </section>

      {/* ================= BAND 2: STUDIO FILTER PILLS + SEARCH + ADD MEMBER CTA ================= */}
      <div className="sc-team-toolbar">
        <div className="sc-filter-pills" role="tablist" aria-label="Filter team members">
          <button
            type="button"
            role="tab"
            aria-selected={filter === "all"}
            className={`sc-filter-pill ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            <span>All</span>
            <span className="sc-pill-count">{counts.total}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "web_designer"}
            className={`sc-filter-pill ${filter === "web_designer" ? "active" : ""}`}
            onClick={() => setFilter("web_designer")}
          >
            <span>Web designers</span>
            <span className="sc-pill-count">{counts.designers}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "admin"}
            className={`sc-filter-pill ${filter === "admin" ? "active" : ""}`}
            onClick={() => setFilter("admin")}
          >
            <span>Administrators</span>
            <span className="sc-pill-count">{counts.admins}</span>
          </button>
          {isDeveloper && (
            <button
              type="button"
              role="tab"
              aria-selected={filter === "developer"}
              className={`sc-filter-pill ${filter === "developer" ? "active" : ""}`}
              onClick={() => setFilter("developer")}
            >
              <span>Developers</span>
              <span className="sc-pill-count">{counts.devs}</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={filter === "disabled"}
            className={`sc-filter-pill ${filter === "disabled" ? "active" : ""}`}
            onClick={() => setFilter("disabled")}
          >
            <span>Disabled</span>
            <span className="sc-pill-count">{counts.disabled}</span>
          </button>
        </div>

        <div className="sc-lib-tools-right">
          <div className="sc-inline-filter">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7.5" />
              <path d="m20 20-3.8-3.8" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find member"
              aria-label="Filter team members by username"
            />
            {search && (
              <button
                type="button"
                className="sc-inline-clear"
                onClick={() => setSearch("")}
                aria-label="Clear filter"
              >
                ×
              </button>
            )}
          </div>

          <button type="button" className="sc-bezel-cta" onClick={openInviteMode}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <path d="M8 3.2v9.6M3.2 8h9.6" />
            </svg>
            <span>Add member</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          key={notice.id}
          className={`sc-team-notice ${notice.type === "err" ? "is-err" : "is-ok"}`}
          role={notice.type === "err" ? "alert" : "status"}
          aria-live="polite"
        >
          <span className="sc-notice-badge" aria-hidden="true">
            {notice.type === "err" ? (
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
            <strong className="sc-notice-title">{notice.title}</strong>
            {notice.detail && <span className="sc-notice-detail">{notice.detail}</span>}
          </div>
          <button
            type="button"
            className="sc-notice-close"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
          {notice.type === "ok" && <span className="sc-notice-timer" aria-hidden="true" />}
        </div>
      )}

      {/* ================= BAND 3: ASYMMETRIC STUDIO ROSTER + NOTCHED MEMBER PASSPORT ================= */}
      <section className="sc-team-split" aria-label="Studio roster and member passport">
        {/* LEFT: TACTILE STUDIO PASS CARDS */}
        <div className="sc-team-roster">
          {filteredUsers.map((u) => {
            const isSelf = u.id === actor.id;
            const display = formatDisplayName(u.username);
            const isSelected = passportMode === "inspect" && selectedUser?.id === u.id;
            const roleClass = u.role === "admin" || u.role === "developer" ? "is-admin" : "is-designer";

            return (
              <button
                key={u.id}
                type="button"
                className={`sc-pass-card ${roleClass} ${!u.active ? "is-off" : ""} ${isSelected ? "is-selected" : ""}`}
                onClick={() => {
                  setSelectedId(u.id);
                  setPassportMode("inspect");
                }}
              >
                <div className="sc-pass-top">
                  <div className="sc-pass-ident">
                    <span className={`sc-pass-seal ${roleClass}`}>
                      {display.charAt(0).toUpperCase() || "?"}
                    </span>
                    <div className="sc-pass-names">
                      <div className="sc-pass-name-row">
                        <strong className="sc-pass-name">{display}</strong>
                        {isSelf && <span className="sc-you-tag">You</span>}
                      </div>
                      <span className="sc-pass-handle">@{u.username}</span>
                    </div>
                  </div>
                  <span className={`sc-role-chip ${roleClass}`}>{roleLabel[u.role]}</span>
                </div>

                <div className="sc-pass-foot">
                  <span>
                    {u.active ? "Active" : "Suspended"} · Added {formatDateShort(u.createdAt)}
                  </span>
                  <span className="sc-pass-cue">{isSelected ? "Inspecting" : "Manage"} →</span>
                </div>
              </button>
            );
          })}

          {filteredUsers.length === 0 && (
            <div className="sc-team-empty-slot">
              <p>No team members match this filter.</p>
              <button
                type="button"
                className="sc-pill-btn"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                }}
              >
                Reset filter
              </button>
            </div>
          )}

          <button
            type="button"
            className={`sc-invite-slot ${passportMode === "invite" ? "is-active" : ""}`}
            onClick={openInviteMode}
          >
            <span className="sc-invite-plus" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M8 3.2v9.6M3.2 8h9.6" />
              </svg>
            </span>
            <strong>Add workspace member</strong>
            <span>Issue login &amp; one-time recovery code</span>
          </button>
        </div>

        {/* RIGHT: TOP-NOTCHED PORCELAIN MEMBER PASSPORT / IN-PLACE INVITE DECK */}
        <aside className="sc-passport-card" aria-label="Member passport">
          <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
            <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
          </svg>

          {passportMode === "invite" ? (
            <div className="sc-passport-inner">
              <div className="sc-passport-head">
                <span className="sc-passport-label">New workspace pass</span>
                <button
                  type="button"
                  className="sc-quiet-link"
                  onClick={() => {
                    setCreateErr(null);
                    setPassportMode("inspect");
                  }}
                >
                  Cancel
                </button>
              </div>

              {createErr && (
                <div className="sc-auth-alert is-err" role="alert">
                  {createErr}
                </div>
              )}

              <form onSubmit={handleCreateSubmit} className="sc-passport-form">
                <div className="sc-passport-field">
                  <label htmlFor="sc-new-username">Username</label>
                  <input
                    id="sc-new-username"
                    type="text"
                    className="sc-passport-input"
                    required
                    minLength={3}
                    autoComplete="off"
                    value={newUsername}
                    onChange={(e) => {
                      setNewUsername(e.target.value);
                      setCreateErr(null);
                    }}
                    placeholder="e.g. designer_ali"
                  />
                  {usernameError && <span className="sc-field-err">{usernameError}</span>}
                </div>

                <div className="sc-passport-field">
                  <label htmlFor="sc-new-password">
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
                          setNewPassword(generateStrongPassword());
                          setShowPassword(true);
                          setCreateErr(null);
                        }}
                      >
                        Generate
                      </button>
                    </span>
                  </label>
                  <input
                    id="sc-new-password"
                    type={showPassword ? "text" : "password"}
                    className="sc-passport-input"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setCreateErr(null);
                    }}
                    placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                  />
                  {(newUsername.length > 0 || newPassword.length > 0) && (
                    <div className="sc-rule-pills">
                      {newUsername.length > 0 && (
                        <span className={`sc-rule-pill ${usernameOk ? "is-pass" : ""}`}>
                          {usernameOk ? "✓" : "○"} Username
                        </span>
                      )}
                      <span className={`sc-rule-pill ${passwordOk ? "is-pass" : ""}`}>
                        {passwordOk ? "✓" : "○"} {newPassword.length}/{MIN_PASSWORD_LENGTH}+ chars
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <span className="sc-passport-block-label">Role</span>
                  <div className={`sc-seg-roles cols-${allowedRoles.length}`}>
                    {allowedRoles.map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`sc-seg-btn ${newRole === r ? "active" : ""}`}
                        onClick={() => setNewRole(r)}
                      >
                        {roleLabel[r]}
                      </button>
                    ))}
                  </div>
                </div>

                <ul className="sc-perm-list">
                  <li className="sc-perm-item">
                    <CheckIcon allowed />
                    <span>Capture &amp; export client guidebooks</span>
                  </li>
                  <li className={`sc-perm-item ${newRole !== "web_designer" ? "" : "is-off"}`}>
                    <CheckIcon allowed={newRole !== "web_designer"} />
                    <span>View all workspace guidebooks</span>
                  </li>
                  <li className={`sc-perm-item ${newRole !== "web_designer" ? "" : "is-off"}`}>
                    <CheckIcon allowed={newRole !== "web_designer"} />
                    <span>Manage team access</span>
                  </li>
                </ul>

                <div className="sc-passport-foot">
                  <span className="sc-guard-note">Creates 1-time recovery key</span>
                  <button type="submit" className="sc-bezel-cta" disabled={!canSubmitNew}>
                    {creating ? "Creating…" : "Create member"}
                  </button>
                </div>
              </form>
            </div>
          ) : passportMode === "created" && createdResult ? (
            <div className="sc-passport-inner">
              <div className="sc-passport-head">
                <span className="sc-passport-label">Pass issued</span>
                <span className="sc-status-chip chip-ok">
                  Active
                </span>
              </div>

              <div className="sc-recovery-panel">
                <strong>{formatDisplayName(createdResult.username)} is ready</strong>
                <p>Share this one-time emergency recovery code securely with the account owner:</p>
                {createdResult.recoveryCode && (
                  <>
                    <div className="sc-recovery-mono">{formatRecoveryCode(createdResult.recoveryCode)}</div>
                    <button type="button" className="sc-pill-btn" onClick={() => void copyRecovery()}>
                      {copiedCode ? "Copied to clipboard" : "Copy recovery code"}
                    </button>
                  </>
                )}
              </div>

              <div className="sc-passport-foot">
                <button type="button" className="sc-pill-btn" onClick={openInviteMode}>
                  Add another
                </button>
                <button
                  type="button"
                  className="sc-bezel-cta"
                  onClick={() => setPassportMode("inspect")}
                >
                  View pass
                </button>
              </div>
            </div>
          ) : selectedUser ? (
            (() => {
              const isSelf = selectedUser.id === actor.id;
              const locked =
                busyUserId === selectedUser.id || isSelf || (!isDeveloper && selectedUser.role === "developer");
              const display = formatDisplayName(selectedUser.username);
              const isElevated = selectedUser.role !== "web_designer";

              return (
                <div className="sc-passport-inner">
                  <div className="sc-passport-head">
                    <span className="sc-passport-label">Member passport</span>
                    <span className={`sc-status-chip ${selectedUser.active ? "chip-ok" : "chip-muted"}`}>
                      {selectedUser.active ? "Active" : "Suspended"}
                    </span>
                  </div>

                  <div className="sc-passport-profile">
                    <span className={`sc-pass-seal is-lg ${isElevated ? "is-admin" : "is-designer"}`}>
                      {display.charAt(0).toUpperCase() || "?"}
                    </span>
                    <div className="sc-passport-ident">
                      <div className="sc-pass-name-row">
                        <h3>{display}</h3>
                        {isSelf && <span className="sc-you-tag">You</span>}
                      </div>
                      <p>
                        @{selectedUser.username} · Joined {formatDateShort(selectedUser.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <span className="sc-passport-block-label">Workspace role</span>
                    <div className={`sc-seg-roles cols-${allowedRoles.length}`}>
                      {allowedRoles.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`sc-seg-btn ${selectedUser.role === r ? "active" : ""}`}
                          disabled={locked || selectedUser.role === r}
                          onClick={() => openConfirm({ kind: "role", user: selectedUser, nextRole: r })}
                        >
                          {roleLabel[r]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="sc-passport-block-label">Included access</span>
                    <ul className="sc-perm-list">
                      <li className="sc-perm-item">
                        <CheckIcon allowed />
                        <span>Connect live WordPress sites</span>
                      </li>
                      <li className="sc-perm-item">
                        <CheckIcon allowed />
                        <span>Repair figures &amp; export A4 PDFs</span>
                      </li>
                      <li className={`sc-perm-item ${isElevated ? "" : "is-off"}`}>
                        <CheckIcon allowed={isElevated} />
                        <span>View all workspace guidebooks</span>
                      </li>
                      <li className={`sc-perm-item ${isElevated ? "" : "is-off"}`}>
                        <CheckIcon allowed={isElevated} />
                        <span>Manage team &amp; member access</span>
                      </li>
                    </ul>
                  </div>

                  <div className="sc-security-banner">
                    <ShieldIcon />
                    <span>
                      {isSelf
                        ? "Self-lockout guard enabled on your active session."
                        : "Role changes and suspensions require confirmation and revoke active sessions."}
                    </span>
                  </div>

                  <div className="sc-passport-foot">
                    {isSelf ? (
                      <span className="sc-guard-note">Protected · current signed-in session</span>
                    ) : (
                      <>
                        <span className="sc-guard-note">
                          {busyUserId === selectedUser.id
                            ? "Saving changes…"
                            : selectedUser.active
                              ? "Can sign in immediately"
                              : "Sign-in paused"}
                        </span>
                        <div className="sc-passport-actions">
                          {selectedUser.active && (
                            <button
                              type="button"
                              className="sc-pill-btn"
                              disabled={locked}
                              onClick={() => openConfirm({ kind: "reset_key", user: selectedUser })}
                            >
                              Reset key
                            </button>
                          )}
                          <button
                            type="button"
                            className="sc-pill-btn"
                            disabled={locked}
                            onClick={() =>
                              openConfirm({
                                kind: "toggle",
                                user: selectedUser,
                                nextActive: !selectedUser.active,
                              })
                            }
                          >
                            {selectedUser.active ? "Disable" : "Restore"}
                          </button>
                          <button
                            type="button"
                            className="sc-pill-btn is-danger"
                            disabled={locked}
                            onClick={() => openConfirm({ kind: "remove", user: selectedUser })}
                          >
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="sc-passport-inner">
              <span className="sc-passport-label">Member passport</span>
              <p className="sc-guard-note">Select a team member or add a new account to manage access.</p>
            </div>
          )}
        </aside>
      </section>

      {/* ================= SECURITY CONFIRMATION POPUP MODAL ================= */}
      {pendingConfirm && (
        <div
          className="sc-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeConfirm();
          }}
        >
          <div
            className="sc-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sc-confirm-title"
            aria-describedby="sc-confirm-desc"
          >
            <div className="sc-confirm-head">
              <span
                className={`sc-confirm-badge ${
                  (pendingConfirm.kind === "toggle" && !pendingConfirm.nextActive) ||
                  pendingConfirm.kind === "create_admin" ||
                  pendingConfirm.kind === "reset_key" ||
                  pendingConfirm.kind === "remove" ||
                  (pendingConfirm.kind === "role" && pendingConfirm.nextRole !== "web_designer")
                    ? "is-danger"
                    : ""
                }`}
                aria-hidden="true"
              >
                <ShieldIcon />
              </span>
              <div>
                <h3 id="sc-confirm-title" className="sc-confirm-title">
                  {pendingConfirm.kind === "role"
                    ? `Change ${formatDisplayName(pendingConfirm.user.username)}'s role?`
                    : pendingConfirm.kind === "toggle"
                      ? pendingConfirm.nextActive
                        ? `Restore ${formatDisplayName(pendingConfirm.user.username)}'s access?`
                        : `Disable ${formatDisplayName(pendingConfirm.user.username)}'s account?`
                      : pendingConfirm.kind === "reset_key"
                        ? `Reset ${formatDisplayName(pendingConfirm.user.username)}'s recovery key?`
                        : pendingConfirm.kind === "remove"
                          ? `Remove ${formatDisplayName(pendingConfirm.user.username)}'s account?`
                          : `Create ${roleLabel[pendingConfirm.role]} account?`}
                </h3>
                <p id="sc-confirm-desc" className="sc-confirm-desc">
                  {pendingConfirm.kind === "role"
                    ? pendingConfirm.nextRole !== "web_designer"
                      ? `${formatDisplayName(pendingConfirm.user.username)} will gain full access to all workspace guidebooks and team controls. Their current sessions will be signed out to apply the new permissions.`
                      : `${formatDisplayName(pendingConfirm.user.username)} will lose workspace admin access and only see their own guidebooks. Their active sessions will be signed out immediately.`
                    : pendingConfirm.kind === "toggle"
                      ? pendingConfirm.nextActive
                        ? `${formatDisplayName(pendingConfirm.user.username)} will be able to sign back into the workspace with their ${roleLabel[pendingConfirm.user.role]} role.`
                        : `${formatDisplayName(pendingConfirm.user.username)} will be signed out of all active sessions immediately and blocked from logging in until restored.`
                      : pendingConfirm.kind === "reset_key"
                        ? `A fresh one-time recovery key will be generated for @${pendingConfirm.user.username} so they can set a new password at /reset-password. Their previous key and active sessions will be revoked immediately.`
                        : pendingConfirm.kind === "remove"
                          ? `@${pendingConfirm.user.username} will be permanently deleted and signed out immediately. Any guidebooks they created will stay in the workspace.`
                          : `@${pendingConfirm.username} will be granted ${roleLabel[pendingConfirm.role]} privileges across all workspace guidebooks and team accounts.`}
                </p>
              </div>
            </div>

            {pendingConfirm.kind === "role" && (
              <div className="sc-confirm-diff">
                <span className="sc-role-chip">{roleLabel[pendingConfirm.user.role]}</span>
                <span className="sc-diff-arrow" aria-hidden="true">→</span>
                <span className={`sc-role-chip ${pendingConfirm.nextRole !== "web_designer" ? "is-admin" : ""}`}>
                  {roleLabel[pendingConfirm.nextRole]}
                </span>
              </div>
            )}

            {confirmNeedsAck && (
              <label className="sc-confirm-check">
                <input
                  type="checkbox"
                  checked={ackChecked}
                  onChange={(e) => setAckChecked(e.target.checked)}
                />
                <span>
                  {pendingConfirm.kind === "remove"
                    ? `I understand removing @${pendingConfirm.user.username} is permanent and cannot be undone`
                    : pendingConfirm.kind === "toggle" || pendingConfirm.kind === "reset_key"
                      ? "I understand this will revoke all active sessions immediately"
                      : "I confirm this workspace privilege change"}
                </span>
              </label>
            )}

            <div className="sc-confirm-actions">
              <button type="button" className="sc-pill-btn" onClick={closeConfirm}>
                Cancel
              </button>
              <button
                type="button"
                className="sc-bezel-cta"
                disabled={confirmNeedsAck && !ackChecked}
                onClick={() => void handleConfirmAction()}
              >
                {pendingConfirm.kind === "role"
                  ? "Confirm role change"
                  : pendingConfirm.kind === "toggle"
                    ? pendingConfirm.nextActive
                      ? "Restore access"
                      : "Disable account"
                    : pendingConfirm.kind === "reset_key"
                      ? "Issue recovery key"
                      : pendingConfirm.kind === "remove"
                        ? "Remove account"
                        : `Create ${roleLabel[pendingConfirm.role]}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
