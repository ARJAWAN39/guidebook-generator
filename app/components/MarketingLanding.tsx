"use client";

import { useCallback, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import AnimatedGuidebook, {
  TOTAL_SPREADS,
  type AnimatedGuidebookHandle,
} from "./AnimatedGuidebook";
import { useTheme } from "./ThemeProvider";
import ThemePullCord from "./ThemePullCord";

gsap.registerPlugin(useGSAP);

interface MarketingLandingProps {
  onSignIn?: () => void;
}

const LEFT_CHARS = ["G", "U", "I", "D", "E"];
const RIGHT_CHARS = ["B", "O", "O", "K"];

const SPREAD_TITLES = [
  "Cover",
  "Contents",
  "Live Toolbar",
  "Elementor Editor",
  "Layout Structure",
];

function ArrowRightIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function MarketingLanding({ onSignIn }: MarketingLandingProps) {
  const root = useRef<HTMLElement>(null);
  const bookRef = useRef<AnimatedGuidebookHandle>(null);

  const { theme } = useTheme();
  const [bookState, setBookState] = useState<{ spread: number; isOpen: boolean }>({
    spread: 0,
    isOpen: false,
  });

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(".mon-header-item", { y: -10, opacity: 0, duration: 0.48, stagger: 0.06 })
          .from(
            ".mon-char",
            { yPercent: 112, opacity: 0, duration: 0.92, stagger: 0.045, ease: "power4.out" },
            "-=0.26",
          )
          .from(".mon-word-index", { y: 8, opacity: 0, duration: 0.55 }, "-=0.52")
          .from(".gb3d-scene", { y: 24, opacity: 0, scale: 0.95, duration: 0.9 }, "-=0.68")
          .from(".mon-bottom-reveal", { y: 14, opacity: 0, duration: 0.55, stagger: 0.07 }, "-=0.44");
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const handleBookState = useCallback((next: { spread: number; isOpen: boolean }) => {
    setBookState(next);
  }, []);

  const ctaContent = (
    <>
      <span className="mon-cta-sheen" aria-hidden="true" />
      <span className="mon-cta-label">Create a guidebook</span>
      <span className="mon-cta-arrow" aria-hidden="true">
        <ArrowRightIcon />
      </span>
    </>
  );

  return (
    <main className="mon-shell" data-theme={theme} id="main" ref={root}>
      {/* ================= TOP BAR ================= */}
      <header className="mon-header">
        <Link className="simple-wordmark mon-header-item" href="/" aria-label="Shinjiru Guidebook home">
          <Image
            src="/brand/shinjiru-logo.png"
            alt="Shinjiru"
            width={679}
            height={246}
            className="brand-logo-img mon-logo-img"
            priority
          />
        </Link>

        <div className="mon-header-controls mon-header-item">
          <ThemePullCord variant="hero" />

          {onSignIn ? (
            <button type="button" className="mon-signin-pill" onClick={onSignIn}>
              Sign in
            </button>
          ) : (
            <Link href="/login" className="mon-signin-pill">
              Sign in
            </Link>
          )}
        </div>
      </header>

      {/* ================= MONUMENTAL KINETIC STAGE ================= */}
      <section className="mon-stage" aria-labelledby="mon-hero-title">
        {/* Kinetic Split: GUIDE <-- [3D OPENING BOOK] --> BOOK (100% Symmetric Spacing!) */}
        <div className={`mon-centerpiece ${bookState.isOpen ? "is-book-open" : ""}`}>
          <h1 id="mon-hero-title" className="mon-split-word" aria-label="Guidebook">
            <span className="mon-word-half mon-word-left" aria-hidden="true">
              {LEFT_CHARS.map((ch, idx) => (
                <span key={`l-${idx}`} className="mon-char-mask">
                  <span className="mon-char mon-char-solid">{ch}</span>
                </span>
              ))}
            </span>

            <span className="mon-word-half mon-word-right" aria-hidden="true">
              {RIGHT_CHARS.map((ch, idx) => (
                <span key={`r-${idx}`} className="mon-char-mask">
                  <span className="mon-char mon-char-outline">{ch}</span>
                </span>
              ))}
              <span key={bookState.spread} className="mon-word-index">
                0{bookState.spread + 1}
              </span>
            </span>
          </h1>

          <AnimatedGuidebook ref={bookRef} theme={theme} onStateChange={handleBookState} />
        </div>

        {/* Focused Bottom-Center Dash Indicators, Tagline & Pill CTA */}
        <div className="mon-action-block">
          <div className="mon-dashes mon-bottom-reveal" role="tablist" aria-label="Guidebook spreads">
            {Array.from({ length: TOTAL_SPREADS }).map((_, idx) => (
              <button
                key={SPREAD_TITLES[idx]}
                type="button"
                role="tab"
                aria-selected={bookState.spread === idx}
                aria-label={`Show ${SPREAD_TITLES[idx]}`}
                title={SPREAD_TITLES[idx]}
                className={`mon-dash ${bookState.spread === idx ? "active" : ""}`}
                onClick={() => bookRef.current?.goToSpread(idx)}
              />
            ))}
          </div>

          <p className="mon-tagline mon-bottom-reveal">
            Turn live WordPress builds into annotated, print-ready client guidebooks.
          </p>

          <div className="mon-cta-wrap mon-bottom-reveal">
            {onSignIn ? (
              <button type="button" className="mon-cta" onClick={onSignIn}>
                {ctaContent}
              </button>
            ) : (
              <Link href="/login" className="mon-cta">
                {ctaContent}
              </Link>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
