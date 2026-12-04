"use client";

import { useEffect, useState } from "react";
import type { AuthUser } from "./AuthModal";

type Role = AuthUser["role"];
type ManagedUser = AuthUser & { active: boolean; createdAt: string };

const roleLabel: Record<Role, string> = {
  web_designer: "Web Designer",
  admin: "Admin",
  developer: "Developer",
};

export default function UserAccessPanel({ actor, onClose }: { actor: AuthUser; onClose: () => void }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("web_designer");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const response = await fetch("/api/admin/users", { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) setUsers(payload.users || []);
    else setMessage(payload.error || "Unable to load users");
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const createUser = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, role }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to create user");
      setUsername("");
      setPassword("");
      setRole("web_designer");
      setMessage(`Account created. Save this recovery code now: ${payload.recoveryCode}`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to create user");
    } finally {
      setBusy(false);
    }
  };

  const updateUser = async (user: ManagedUser, patch: { role?: Role; active?: boolean }) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to update user");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update user");
    } finally {
      setBusy(false);
    }
  };

  const allowedRoles = actor.role === "developer" ? (["web_designer", "admin", "developer"] as Role[]) : (["web_designer", "admin"] as Role[]);

  return (
    <section className="access-panel" aria-labelledby="access-title">
      <div className="panel-heading">
        <div><h2 id="access-title">User access</h2><p>Create accounts and assign the least access required.</p></div>
        <button type="button" className="icon-button" aria-label="Close user access" onClick={onClose}>×</button>
      </div>
      <form className="access-create" onSubmit={createUser}>
        <label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={64} required /></label>
        <label>Temporary password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={256} autoComplete="new-password" required /></label>
        <label>Role<select value={role} onChange={(event) => setRole(event.target.value as Role)}>{allowedRoles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}</select></label>
        <button type="submit" className="btn-primary" disabled={busy}>Create user</button>
      </form>
      {message && <p className="access-message" role="status">{message}</p>}
      <div className="access-list">
        {users.map((user) => (
          <article key={user.id} className="access-user">
            <div><strong>{user.username}</strong><span>{user.active ? "Active" : "Disabled"}</span></div>
            <select aria-label={`Role for ${user.username}`} value={user.role} disabled={busy || user.id === actor.id || (actor.role === "admin" && user.role === "developer")} onChange={(event) => void updateUser(user, { role: event.target.value as Role })}>
              {allowedRoles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}</select>
            <button type="button" className="text-button" disabled={busy || user.id === actor.id || (actor.role === "admin" && user.role === "developer")} onClick={() => void updateUser(user, { active: !user.active })}>{user.active ? "Disable" : "Enable"}</button>
          </article>
        ))}
      </div>
    </section>
  );
}
