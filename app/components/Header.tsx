"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
    <header className="app-header">
      <div className="app-header-inner">
        <Link className="wordmark" href="/" aria-label="Guidebook Automation home">
          <span className="wordmark-symbol" aria-hidden="true"><span /><span /><span /></span>
          <span>Guidebook</span>
        </Link>

        <div className="header-controls">
          {!user && (
            <>
              <nav className="marketing-nav" aria-label="Primary navigation">
                <a href="#how-it-works">How it works</a>
                <a href="#output">Output</a>
                <a href="#security">Security</a>
              </nav>
              <button type="button" className="paper-button paper-button-ink header-signin" onClick={onSignIn}>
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
                  <svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
                </span>
              </button>

              {menuOpen && (
                <div className="header-menu" id="header-account-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onOpenScans)}>
                    Recent guidebooks <span className="header-menu-count">{scanCount}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onChangePassword)}>
                    Change password
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onRegenerateRecovery)}>
                    New recovery code
                  </button>
                  <button type="button" role="menuitem" onClick={() => runMenuAction(onRestartWorker)} disabled={workerBusy}>
                    {workerBusy ? "Restarting…" : "Restart worker"}
                  </button>
                  <div className="header-menu-divider" role="separator" />
                  <button type="button" role="menuitem" className="danger" onClick={() => runMenuAction(onSignOut)}>
                    Sign out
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
