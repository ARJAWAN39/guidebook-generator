"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTheme } from "./ThemeProvider";

interface ThemePullCordProps {
  /** "hero" for landing & auth (48x78), "compact" for console & workspace headers (40x62) */
  variant?: "hero" | "compact";
  className?: string;
}

export default function ThemePullCord({
  variant = "compact",
  className = "",
}: ThemePullCordProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const uid = useId().replace(/:/g, "");

  const btnRef = useRef<HTMLButtonElement>(null);
  const [pullPx, setPullPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [swayTick, setSwayTick] = useState(0);
  const dragRef = useRef<{ active: boolean; startY: number; maxPull: number }>({
    active: false,
    startY: 0,
    maxPull: 0,
  });
  const pullTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pullTimerRef.current) window.clearTimeout(pullTimerRef.current);
    };
  }, []);

  const fireToggle = () => {
    const rect = btnRef.current?.getBoundingClientRect();
    const origin = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + 10 }
      : undefined;
    setSwayTick((n) => n + 1);
    toggleTheme(origin);
  };

  const triggerPullClick = () => {
    if (pullTimerRef.current) window.clearTimeout(pullTimerRef.current);
    setPullPx(variant === "hero" ? 16 : 13);
    pullTimerRef.current = window.setTimeout(() => {
      fireToggle();
      setPullPx(0);
      pullTimerRef.current = null;
    }, 110);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, startY: e.clientY, maxPull: 0 };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const rawDy = Math.max(0, e.clientY - dragRef.current.startY);
    const damped = Math.min(28, rawDy * 0.72);
    if (damped > dragRef.current.maxPull) dragRef.current.maxPull = damped;
    setPullPx(damped);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const maxPull = dragRef.current.maxPull;
    dragRef.current.active = false;
    setIsDragging(false);

    if (maxPull >= 11) {
      setPullPx(0);
      fireToggle();
    } else if (maxPull < 5) {
      triggerPullClick();
    } else {
      setPullPx(0);
      setSwayTick((n) => n + 1);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      triggerPullClick();
    }
  };

  const isCompact = variant === "compact";
  const baseEnd = isCompact ? 34 : 44;
  const endY = baseEnd + pullPx;
  const beadCount = isCompact ? 4 : 5;
  const beads = Array.from({ length: beadCount }, (_, idx) => {
    const t = (idx + 1) / (beadCount + 1);
    return 11.5 + t * (endY - 11.5);
  });

  const beamId = `mon-lamp-beam-${uid}`;
  const weightLightId = `mon-weight-light-${uid}`;
  const weightDarkId = `mon-weight-dark-${uid}`;
  const handleOffsetY = isCompact ? -10 : 0;

  return (
    <button
      ref={btnRef}
      type="button"
      className={`mon-cord-toggle ${isCompact ? "is-compact" : ""} ${isDark ? "is-dark" : ""} ${isDragging ? "is-dragging" : ""} ${className}`.trim()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
      aria-label={
        isDark
          ? "Pull cord to switch to Light mode"
          : "Pull cord to switch to Dark mode"
      }
      aria-pressed={isDark}
      title={isDark ? "Pull or click for Light mode" : "Pull or click for Dark mode"}
    >
      <span key={swayTick} className={`mon-cord-wrap ${swayTick > 0 ? "is-swaying" : ""}`}>
        <svg
          className="mon-cord-svg"
          viewBox={isCompact ? "0 0 44 74" : "0 0 48 88"}
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={beamId}
              x1={isCompact ? "22" : "24"}
              y1="10"
              x2={isCompact ? "22" : "24"}
              y2={isCompact ? "66" : "78"}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#f5c96b" stopOpacity="0.34" />
              <stop offset="55%" stopColor="#f5c96b" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#f5c96b" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={weightLightId} x1="18" y1="0" x2="30" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#35322e" />
              <stop offset="100%" stopColor="#141416" />
            </linearGradient>
            <linearGradient id={weightDarkId} x1="18" y1="0" x2="30" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ef233c" />
              <stop offset="100%" stopColor="#a80015" />
            </linearGradient>
          </defs>

          <g transform={isCompact ? "translate(-2, 0)" : undefined}>
            <path
              className="mon-lamp-beam"
              d={isCompact ? "M 16 10 L 32 10 L 45 66 L 3 66 Z" : "M 16 11 L 32 11 L 47 78 L 1 78 Z"}
              fill={`url(#${beamId})`}
            />

            <path
              className="mon-lamp-cap"
              d="M 11 0 L 37 0 L 34 8.5 Q 24 12.2 14 8.5 Z"
            />
            <ellipse className="mon-lamp-bulb" cx="24" cy="10.4" rx="6.6" ry="2.2" />

            <g className="mon-cord-pendulum">
              <line
                className="mon-cord-wire"
                x1="24"
                y1="11.5"
                x2="24"
                y2={endY}
                strokeWidth="1.25"
              />

              {beads.map((cy, idx) => (
                <circle
                  key={idx}
                  className="mon-cord-bead"
                  cx="24"
                  cy={cy}
                  r={isCompact ? "1.55" : "1.7"}
                />
              ))}

              <g
                className={`mon-cord-handle ${pullPx >= 11 ? "is-primed" : ""}`}
                transform={`translate(0, ${pullPx + handleOffsetY})`}
              >
                <rect
                  className="mon-cord-collar"
                  x="21.4"
                  y="43.5"
                  width="5.2"
                  height="3.2"
                  rx="1.6"
                />
                <path
                  className="mon-cord-body"
                  d="M 24 46.2 C 27.6 46.2 29.8 50.4 29.8 56.2 C 29.8 60.4 27.3 63.4 24 63.4 C 20.7 63.4 18.2 60.4 18.2 56.2 C 18.2 50.4 20.4 46.2 24 46.2 Z"
                  fill={isDark ? `url(#${weightDarkId})` : `url(#${weightLightId})`}
                />
                <path
                  d="M 22.1 49.8 C 21.3 51.8 21.1 55.2 21.6 58.2"
                  stroke="rgba(255,255,255,0.34)"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                />
              </g>
            </g>
          </g>
        </svg>
      </span>
    </button>
  );
}
