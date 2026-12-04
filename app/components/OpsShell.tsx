"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import gsap from "gsap";
import type { DashboardUser } from "@/lib/scans/db";
import ThemePullCord from "./ThemePullCord";

interface OpsShellProps {
  user: DashboardUser;
  guidebookCount: number;
  workerRunning?: boolean;
  workerAvailable?: boolean;
  children: ReactNode;
}

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function resolvePageHeader(pathname: string, isDeveloper: boolean): { title: string; subtitle: string } {
  if (pathname.startsWith("/guidebooks")) {
    return {
      title: "Guidebooks",
      subtitle: isDeveloper
        ? "Searchable archive of captured WordPress manuals and handover PDFs"
        : "Client WordPress manuals ready to review and export",
    };
  }
  if (pathname === "/team/new") {
    return {
      title: "Add member",
      subtitle: "Create a designer or admin login with a one-time recovery code",
    };
  }
  if (pathname.startsWith("/team")) {
    return {
      title: "Team",
      subtitle: isDeveloper
        ? "Manage operator roles, account status, and workspace permissions"
        : "Manage web designers and admin access",
    };
  }
  if (pathname.startsWith("/activity")) {
    return {
      title: "Activity log",
      subtitle: "Chronological record of workspace actions and sign-ins",
    };
  }
  if (pathname.startsWith("/worker")) {
    return {
      title: "Worker engine",
      subtitle: "Inspect container state and control the Playwright browser worker",
    };
  }
  return {
    title: isDeveloper ? "System console" : "Overview",
    subtitle: isDeveloper
      ? "Live runtime telemetry, capture rhythm, and pipeline triage"
      : "Client handover manuals and team",
  };
}

function OpsSearchForm() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") || "";
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const value = draft !== null ? draft : urlQuery;

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => {
      window.removeEventListener("keydown", onGlobalKey);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const syncGuidebooksRoute = (nextValue: string) => {
    const trimmed = nextValue.trim();
    const target = trimmed ? `/guidebooks?q=${encodeURIComponent(trimmed)}` : "/guidebooks";
    router.replace(target, { scroll: false });
  };

  const handleChange = (nextValue: string) => {
    setDraft(nextValue);
    if (pathname.startsWith("/guidebooks")) {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        syncGuidebooksRoute(nextValue);
        setDraft(null);
      }, 180);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    const trimmed = value.trim();
    setDraft(null);
    router.push(trimmed ? `/guidebooks?q=${encodeURIComponent(trimmed)}` : "/guidebooks");
  };

  const handleClear = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setDraft(null);
    if (pathname.startsWith("/guidebooks")) {
      router.replace("/guidebooks", { scroll: false });
    }
  };

  return (
    <form className="sc-bezel-search" onSubmit={handleSubmit}>
      <svg
        className="sc-search-ico"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7.5" />
        <path d="m20 20-3.8-3.8" />
      </svg>
      <input
        ref={inputRef}
        type="text"
        className="sc-search-input"
        placeholder="Search"
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (value) handleClear();
            else inputRef.current?.blur();
          }
        }}
        aria-label="Search guidebooks by domain or title"
      />
      {value ? (
        <button
          type="button"
          className="sc-search-clear"
          aria-label="Clear search"
          onClick={handleClear}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      ) : (
        <kbd className="sc-search-kbd" aria-hidden="true">/</kbd>
      )}
    </form>
  );
}

export default function OpsShell({
  user,
  guidebookCount,
  children,
}: OpsShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isDeveloper = user.role === "developer";
  const isAdmin = user.role === "admin";
  const canManageTeam = isDeveloper || isAdmin;
  const pageHeader = resolvePageHeader(pathname, isDeveloper);

  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const sliderRef = useRef<HTMLSpanElement>(null);
  const sliderInitRef = useRef(false);

  // Liquid GSAP sliding indicator inside the top navigation bar
  useLayoutEffect(() => {
    const nav = navRef.current;
    const slider = sliderRef.current;
    if (!nav || !slider) return;

    const positionSlider = (animate: boolean) => {
      const activeEl = nav.querySelector<HTMLElement>(".sc-nav-pill.active");
      if (!activeEl) {
        gsap.set(slider, { opacity: 0 });
        return;
      }
      const x = activeEl.offsetLeft;
      const w = activeEl.offsetWidth;
      const h = activeEl.offsetHeight;
      const y = activeEl.offsetTop;

      if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        gsap.set(slider, { x, y, width: w, height: h, opacity: 1 });
      } else {
        gsap.to(slider, {
          x,
          y,
          width: w,
          height: h,
          opacity: 1,
          duration: 0.34,
          ease: "power3.out",
          overwrite: "auto",
        });
      }
    };

    positionSlider(sliderInitRef.current);
    sliderInitRef.current = true;

    const onResize = () => positionSlider(false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [pathname, guidebookCount]);

  // Clean PowerPoint-style glide unfurl for the account dropdown menu
  useEffect(() => {
    if (!menuOpen || !menuPanelRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const panel = menuPanelRef.current;
    gsap.fromTo(
      panel,
      { y: -6, scale: 0.97, opacity: 0, transformOrigin: "top right" },
      { y: 0, scale: 1, opacity: 1, duration: 0.26, ease: "power3.out", clearProps: "transform" },
    );
  }, [menuOpen]);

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

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMenuOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.sessionStorage.removeItem("guidebook-active-scan");
      router.replace("/login");
      router.refresh();
    }
  };

  const isNavActive = (href: string): boolean => {
    if (href === "/team") {
      return pathname === "/team" || pathname.startsWith("/team/");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const displayName = formatDisplayName(user.username);
  const initial = displayName.charAt(0).toUpperCase() || "?";

  return (
    <div className="sc-console-root">
      <div className="sc-obsidian-frame">
        {/* ================= UNIFIED SCULPTED S-CURVE LINEN BEZEL ================= */}
        <header className="sc-bezel-header">
          <div className="sc-canvas-ear">
            <div className="sc-ear-brand-row">
              <Link href="/dashboard" className="sc-ear-logo-link" aria-label="Shinjiru Guidebook home">
                <Image
                  src="/brand/shinjiru-logo.png"
                  alt="Shinjiru"
                  width={679}
                  height={246}
                  className="sc-ear-logo"
                  priority
                />
              </Link>
              <span className="sc-ear-divider" aria-hidden="true" />
              <div className="sc-ear-copy">
                <h1 key={pageHeader.title} className="sc-ear-title">{pageHeader.title}</h1>
              </div>
            </div>

            <svg
              className="sc-ear-curve"
              viewBox="0 0 56 68"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M0 0 C22 0 30 68 56 68 L0 68 Z" fill="var(--sc-canvas)" />
            </svg>
          </div>

          <div className="sc-bezel-dock">
            <nav ref={navRef} className="sc-bezel-nav" aria-label="Console navigation">
              <span ref={sliderRef} className="sc-nav-slider" aria-hidden="true" />
              <Link href="/dashboard" className={`sc-nav-pill ${isNavActive("/dashboard") ? "active" : ""}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>Overview</span>
              </Link>

              <Link href="/guidebooks" className={`sc-nav-pill ${isNavActive("/guidebooks") ? "active" : ""}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
                <span>Guidebooks</span>
                <span className="sc-nav-count">{guidebookCount}</span>
              </Link>

              {canManageTeam && (
                <Link href="/team" className={`sc-nav-pill ${isNavActive("/team") ? "active" : ""}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                  <span>Team</span>
                </Link>
              )}

              {isDeveloper && (
                <>
                  <Link href="/activity" className={`sc-nav-pill ${isNavActive("/activity") ? "active" : ""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 12h4l3-7 4 14 3-7h4" />
                    </svg>
                    <span>Activity</span>
                  </Link>

                  <Link href="/worker" className={`sc-nav-pill ${isNavActive("/worker") ? "active" : ""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="3" width="20" height="7" rx="2" />
                      <rect x="2" y="14" width="20" height="7" rx="2" />
                      <path d="M6 6.5h.01M6 17.5h.01" />
                    </svg>
                    <span>Engine</span>
                  </Link>
                </>
              )}
            </nav>

            <div className="sc-bezel-actions">
              <Suspense
                fallback={
                  <div className="sc-bezel-search">
                    <input type="text" className="sc-search-input" placeholder="Search" readOnly />
                  </div>
                }
              >
                <OpsSearchForm />
              </Suspense>

              <Link href="/scan" className="sc-bezel-cta">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                  <path d="M8 3.2v9.6M3.2 8h9.6" />
                </svg>
                <span>New capture</span>
              </Link>

              <ThemePullCord variant="compact" />

              <div className="sc-account-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="sc-account-pill"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((prev) => !prev)}
                >
                  <span className="sc-account-avatar" aria-hidden="true">{initial}</span>
                  <span className="sc-account-name">{displayName}</span>
                  <svg className={`sc-account-chev ${menuOpen ? "open" : ""}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m4 6 4 4 4-4" />
                  </svg>
                </button>

                {menuOpen && (
                  <div ref={menuPanelRef} className="sc-account-menu" role="menu">
                    <div className="sc-account-menu-head">
                      <strong>{displayName}</strong>
                      <span>{isDeveloper ? "Developer" : isAdmin ? "Administrator" : "Web Designer"}</span>
                    </div>
                    <div className="sc-account-divider" role="separator" />
                    <Link href="/account/password" role="menuitem" onClick={() => setMenuOpen(false)}>
                      Change password &amp; recovery
                    </Link>
                    <div className="sc-account-divider" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="sc-account-signout"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                    >
                      {signingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* ================= DAYLIGHT COTTON PAPER STUDIO CANVAS ================= */}
        <div className="sc-studio-canvas">
          {!pathname.startsWith("/dashboard") &&
            !pathname.startsWith("/guidebooks") &&
            !pathname.startsWith("/team") &&
            !pathname.startsWith("/account") &&
            !pathname.startsWith("/activity") &&
            !pathname.startsWith("/worker") && (
            <div className="sc-subpage-intro">
              <p>{pageHeader.subtitle}</p>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
