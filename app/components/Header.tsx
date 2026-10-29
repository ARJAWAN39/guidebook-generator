"use client";

import { useEffect, useRef, useState } from "react";
import type { AuthUser } from "./AuthModal";

interface HeaderProps {
  user: AuthUser | null;
  scanCount?: number;
  workerBusy?: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenScans: () => void;
  onChangePassword: () => void;
  onRegenerateRecovery: () => void;
  onRestartWorker: () => void;
}

export default function Header({
  user,
  scanCount = 0,
  workerBusy = false,
  onSignIn,
  onSignOut,
  onOpenScans,
  onChangePassword,
  onRegenerateRecovery,
  onRestartWorker,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const runMenuAction = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

  const initial = user?.username.charAt(0).toUpperCase() || "?";

  return (
    <header
      style={{
        width: "100%",
        borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        background: "rgba(7, 9, 14, 0.7)",
        backdropFilter: "blur(16px)",
        position: "sticky",
        top: 0,
        zIndex: 50,
        padding: "16px 24px",
      }}
    >
      <div
        style={{
          maxWidth: "1200px",
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
        }}
      >
        {/* Logo Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "12px",
              background: "linear-gradient(135deg, #6366f1 0%, #06b6d4 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 0 20px rgba(99, 102, 241, 0.4)",
              fontSize: "20px",
              flexShrink: 0,
            }}
          >
            📖
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                className="gradient-text"
                style={{ fontSize: "1.3rem", fontWeight: "700", fontFamily: "var(--font-heading)", whiteSpace: "nowrap" }}
              >
                Guidebook Evidence
              </span>
              <span className="badge badge-indigo header-version">Phase 1 • v1.0.1</span>
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "-2px" }}>
              Safe WordPress workflow discovery
            </p>
          </div>
        </div>

        {/* Account controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0 }}>
          {!user && (
            <>
              <div className="badge badge-emerald header-status" style={{ alignItems: "center", gap: "6px" }}>
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    backgroundColor: "#10b981",
                    boxShadow: "0 0 8px #10b981",
                  }}
                />
                Read-only engine
              </div>
              <button type="button" className="btn-primary header-signin" onClick={onSignIn}>
                Sign in
              </button>
            </>
          )}

          {user && (
            <div className="header-account" ref={menuRef}>
              <button
                type="button"
                className="header-account-button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls="header-account-menu"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className="header-avatar" aria-hidden="true">
                  {initial}
                </span>
                <span className="header-account-name">{user.username}</span>
                <span className={`header-chevron${menuOpen ? " open" : ""}`} aria-hidden="true">
                  ▾
                </span>
              </button>

              {menuOpen && (
                <div className="header-menu" id="header-account-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onOpenScans)}>
                    <span aria-hidden="true">📋</span> My Scans <span className="header-menu-count">{scanCount}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onChangePassword)}>
                    <span aria-hidden="true">🔑</span> Change password
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onRegenerateRecovery)}>
                    <span aria-hidden="true">🛟</span> New recovery code
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onRestartWorker)} disabled={workerBusy}>
                    <span aria-hidden="true">{workerBusy ? "⏳" : "🔄"}</span>{" "}
                    {workerBusy ? "Restarting…" : "Restart worker"}
                  </button>
                  <div className="header-menu-divider" role="separator" />
                  <button type="button" role="menuitem" className="danger" onClick={() => runMenuAction(onSignOut)}>
                    <span aria-hidden="true">↩</span> Sign out
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
