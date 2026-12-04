"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthUser } from "./AuthModal";
import ThemePullCord from "./ThemePullCord";

interface HeaderProps {
  user: AuthUser | null;
  scanCount?: number;
}

export default function Header({ user, scanCount = 0 }: HeaderProps) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const openMenu = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    setMenuMounted(true);
    window.requestAnimationFrame(() => setMenuOpen(true));
  };

  const closeMenu = () => {
    setMenuOpen(false);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setMenuMounted(false), 140);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    closeMenu();
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.sessionStorage.removeItem("guidebook-active-scan");
      router.replace("/login");
      router.refresh();
    }
  };

  const displayName = user
    ? user.username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`)
    : "";
  const initial = displayName.charAt(0).toUpperCase() || "?";
  const homeHref = user ? "/dashboard" : "/";

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link className="wordmark" href={user ? homeHref : "/"} aria-label="Shinjiru Guidebook home">
          <Image src="/brand/shinjiru-logo.png" alt="Shinjiru" width={679} height={246} className="brand-logo-img" priority />
        </Link>

        <div className="header-controls">
          <ThemePullCord variant="compact" />
          {!user && (
            <>
              <nav className="marketing-nav" aria-label="Primary navigation">
                <a href="#how-it-works">How it works</a>
                <a href="#output">Output</a>
                <a href="#security">Security</a>
              </nav>
              <Link href="/login" className="paper-button paper-button-ink header-signin" style={{ textDecoration: "none" }}>
                Sign in
              </Link>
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
                onClick={() => (menuOpen ? closeMenu() : openMenu())}
              >
                <span className="header-avatar" aria-hidden="true">
                  {initial}
                </span>
                <span className="header-account-name">{displayName}</span>
                <span className="header-account-role">
                  {user.role === "web_designer" ? "Designer" : user.role === "developer" ? "Developer" : "Admin"}
                </span>
                <span className={`header-chevron${menuOpen ? " open" : ""}`} aria-hidden="true">
                  <svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
                </span>
              </button>

              {menuMounted && (
                <div className="header-menu" id="header-account-menu" role="menu" data-open={menuOpen ? "true" : "false"}>
                  {(user.role === "admin" || user.role === "developer") && (
                    <Link href="/dashboard" role="menuitem" onClick={closeMenu}>
                      {user.role === "developer" ? "Developer operations" : "Workspace administration"}
                    </Link>
                  )}
                  <Link href="/scan" role="menuitem" onClick={closeMenu}>
                    Connect WordPress site
                  </Link>
                  <Link href="/guidebooks" role="menuitem" onClick={closeMenu}>
                    {user.role === "web_designer" ? "My guidebooks" : "Workspace guidebooks"}{" "}
                    <span className="header-menu-count">{scanCount}</span>
                  </Link>
                  <div className="header-menu-divider" role="separator" />
                  <Link href="/account/password" role="menuitem" onClick={closeMenu}>
                    Change password &amp; recovery
                  </Link>
                  <div className="header-menu-divider" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                  >
                    {signingOut ? "Signing out…" : "Sign out"}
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
