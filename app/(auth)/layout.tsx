import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import ThemePullCord from "@/app/components/ThemePullCord";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sc-auth-shell">
      <div className="sc-auth-frame">
        <header className="sc-auth-topbar">
          <Link className="sc-brand-link" href="/" aria-label="Shinjiru Guidebook home">
            <Image
              src="/brand/shinjiru-logo.png"
              alt="Shinjiru"
              width={679}
              height={246}
              className="sc-brand-logo"
              priority
            />
          </Link>
          <div className="sc-auth-topbar-actions">
            <ThemePullCord variant="hero" />
            <Link href="/" className="sc-auth-back">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M12.5 8h-9m0 0 3.75-3.75M3.5 8l3.75 3.75"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Home</span>
            </Link>
          </div>
        </header>

        <main className="sc-auth-main">{children}</main>

        <footer className="sc-auth-footer">
          <span>Invite-only workspace</span>
          <span aria-hidden="true">·</span>
          <span>Ask an administrator for access</span>
        </footer>
      </div>
    </div>
  );
}
