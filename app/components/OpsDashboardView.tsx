"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import type { AdminOperationsSnapshot, DeveloperSystemSnapshot } from "@/lib/scans/dal";
import type { DashboardRole, DashboardUser, UserScanSummary } from "@/lib/scans/db";
import { parseScanErrorMessage } from "@/lib/scans/snapshot-helpers";

const roleLabel: Record<DashboardRole, string> = {
  web_designer: "Web designer",
  admin: "Administrator",
  developer: "Developer",
};

function getTimeGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

type DeckTab = "attention" | "ready" | "all" | "team";

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatDayShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso.slice(5, 10);
  }
}

function formatUptime(startedAt?: string): string {
  if (!startedAt) return "Unavailable";
  const ts = Date.parse(startedAt);
  if (!Number.isFinite(ts) || ts <= 0) return "Unavailable";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return `${hours}h ${remMins}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function formatDisplayName(username: string): string {
  return username.replace(/(^|[\s._-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function cleanManualTitle(title: string | null | undefined, host: string): string {
  if (!title) return host;
  const cleaned = title
    .replace(/^Dashboard\s*[‹<—–-]\s*/i, "")
    .replace(/\s*—\s*WordPress$/i, "")
    .trim();
  return cleaned || host;
}

function isTerminal(status: string): boolean {
  return ["completed", "partial", "blocked", "failed", "cancelled"].includes(status);
}

function cleanErrorText(raw: string): string {
  return raw
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/\[(?:\d{1,2};)*\d{1,2}m/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function summarizeError(raw: string, max = 140): string {
  const cleaned = cleanErrorText(raw);
  const cut = cleaned.split(/\s(?:Call log:|=+ logs =+|Browser logs:)/i)[0];
  const firstSentence = cut.match(/^(.+?[.!?])(\s|$)/)?.[1] ?? cut;
  const base = firstSentence.length >= 36 ? firstSentence : cut;
  return base.length > max ? `${base.slice(0, max - 1).trimEnd()}…` : base;
}

function summarizeAdminIssue(status: string, parsedHeadline?: string, missingCount = 0): string {
  if (!isTerminal(status)) return "Capture running in background";
  if (status === "completed") return "All planned figures verified for A4 PDF handover";
  if (status === "partial") {
    return missingCount > 0
      ? `${missingCount} planned figure${missingCount === 1 ? "" : "s"} need recapture before handover`
      : "Some figures are missing and need review before handover";
  }
  if (parsedHeadline && /anti-bot firewall|webshield/i.test(parsedHeadline)) {
    return "Blocked by target hosting firewall during sign-in";
  }
  if (parsedHeadline && /mfa|captcha|sso/i.test(parsedHeadline)) {
    return "Blocked by interactive login verification (MFA, CAPTCHA, or SSO)";
  }
  if (status === "blocked") {
    return "WordPress login could not reach admin dashboard — verify URL and credentials";
  }
  if (status === "cancelled") {
    return "Capture stopped manually before completion";
  }
  return "Capture did not finish cleanly — start a fresh run or check site availability";
}

function formatAuditAction(action: string): string {
  return action.replaceAll(".", " · ").replaceAll("_", " ");
}

function getToneForStatus(status: string): "ok" | "warn" | "err" | "live" | "muted" {
  if (status === "completed") return "ok";
  if (!isTerminal(status)) return "live";
  if (status === "partial") return "warn";
  if (status === "blocked" || status === "failed") return "err";
  return "muted";
}

function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8h9M8.5 4l4 4-4 4" />
    </svg>
  );
}

interface DayBucket {
  key: string;
  label: string;
  total: number;
  completed: number;
}

// Precompute 21 calibrated studio dial ticks along the 180° top semicircle (cx=100, cy=104, r=86..92)
const DIAL_TICKS = Array.from({ length: 21 }, (_, idx) => {
  const angle = Math.PI - (idx / 20) * Math.PI;
  const isMajor = idx % 5 === 0;
  const rInner = isMajor ? 85 : 87.5;
  const rOuter = 92;
  return {
    idx,
    isMajor,
    x1: Number((100 + rInner * Math.cos(angle)).toFixed(2)),
    y1: Number((104 - rInner * Math.sin(angle)).toFixed(2)),
    x2: Number((100 + rOuter * Math.cos(angle)).toFixed(2)),
    y2: Number((104 - rOuter * Math.sin(angle)).toFixed(2)),
  };
});

export default function OpsDashboardView({
  user,
  scans,
  developerSystem,
  adminOps,
}: {
  user: DashboardUser;
  scans: UserScanSummary[];
  developerSystem: DeveloperSystemSnapshot | null;
  adminOps: AdminOperationsSnapshot | null;
}) {
  const isDeveloper = user.role === "developer" && developerSystem !== null;
  const isAdmin = user.role === "admin";
  const canManageTeam = isDeveloper || isAdmin;
  const statusCounts = useMemo<Record<string, number>>(() => {
    if (developerSystem) return developerSystem.telemetry.statusCounts;
    if (adminOps) return adminOps.statusCounts;
    const derived: Record<string, number> = {};
    for (const s of scans) {
      derived[s.status] = (derived[s.status] || 0) + 1;
    }
    return derived;
  }, [adminOps, developerSystem, scans]);

  const totalScans = Math.max(
    developerSystem?.telemetry.totalScans ?? adminOps?.totalScans ?? 0,
    scans.length,
  );
  const recentAuditEvents = developerSystem?.recentAuditEvents ?? adminOps?.recentAuditEvents ?? [];

  const completedCount = statusCounts.completed || 0;
  const partialCount = statusCounts.partial || 0;
  const blockedCount = statusCounts.blocked || 0;
  const failedCount = statusCounts.failed || 0;
  const cancelledCount = statusCounts.cancelled || 0;
  const activeScanCount =
    (statusCounts.queued || 0) +
    (statusCounts.authenticating || 0) +
    (statusCounts.discovering || 0) +
    (statusCounts.planning || 0) +
    (statusCounts.capturing || 0) +
    (statusCounts.synthesizing || 0) +
    (statusCounts.verifying || 0);

  const attentionCount = partialCount + blockedCount + failedCount + activeScanCount;
  // For Admins, compute readiness from active client manuals (Ready + Follow-up) so the breakdown always adds up 100% cleanly
  const readinessDenom = isDeveloper ? totalScans : completedCount + attentionCount;
  const readinessPct = readinessDenom > 0 ? Math.round((completedCount / readinessDenom) * 100) : 0;
  const readinessPrecise =
    readinessDenom > 0 ? `${((completedCount / readinessDenom) * 100).toFixed(1)}%` : "0%";
  const displayName = formatDisplayName(user.username);
  const [welcomeMeta, setWelcomeMeta] = useState<{ greeting: string; dateLabel: string }>({
    greeting: "Welcome back",
    dateLabel: "",
  });

  useEffect(() => {
    const now = new Date();
    setWelcomeMeta({
      greeting: getTimeGreeting(now.getHours()),
      dateLabel: new Intl.DateTimeFormat("en-MY", {
        weekday: "long",
        day: "numeric",
        month: "short",
      }).format(now),
    });
  }, []);

  const adminTotalUsers = adminOps ? adminOps.usersByRole.admin + adminOps.usersByRole.web_designer : 0;
  const devTotalUsers = developerSystem
    ? developerSystem.telemetry.usersByRole.developer +
      developerSystem.telemetry.usersByRole.admin +
      developerSystem.telemetry.usersByRole.web_designer
    : adminTotalUsers;
  const visibleTeamTotal = isDeveloper ? devTotalUsers : adminTotalUsers;

  const attentionScans = useMemo(
    () =>
      scans.filter(
        (s) => !isTerminal(s.status) || s.status === "partial" || s.status === "blocked" || s.status === "failed",
      ),
    [scans],
  );
  const readyScans = useMemo(() => scans.filter((s) => s.status === "completed"), [scans]);

  const folderDeckScans = useMemo(() => {
    const picked: UserScanSummary[] = [];
    for (const s of [...attentionScans, ...readyScans, ...scans]) {
      if (!picked.some((p) => p.id === s.id)) picked.push(s);
      if (picked.length >= 3) break;
    }
    return picked;
  }, [attentionScans, readyScans, scans]);

  const dayBuckets = useMemo<DayBucket[]>(() => {
    const map = new Map<string, DayBucket>();
    for (const s of scans) {
      const dateObj = new Date(s.createdAt);
      if (Number.isNaN(dateObj.getTime())) continue;
      const key = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}-${String(dateObj.getDate()).padStart(2, "0")}`;
      const existing = map.get(key) ?? {
        key,
        label: formatDayShort(s.createdAt),
        total: 0,
        completed: 0,
      };
      existing.total += 1;
      if (s.status === "completed") existing.completed += 1;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-7);
  }, [scans]);

  const maxBucketTotal = useMemo(() => Math.max(1, ...dayBuckets.map((b) => b.total)), [dayBuckets]);
  const defaultPeakIdx = useMemo(() => {
    if (dayBuckets.length === 0) return -1;
    let best = dayBuckets.length - 1;
    for (let i = 0; i < dayBuckets.length; i++) {
      if (dayBuckets[i].total >= dayBuckets[best].total) best = i;
    }
    return best;
  }, [dayBuckets]);

  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const activeBarIdx = hoveredBarIdx !== null ? hoveredBarIdx : defaultPeakIdx;

  const [activeTab, setActiveTab] = useState<DeckTab>(attentionScans.length > 0 ? "attention" : "ready");
  const [queueFilter, setQueueFilter] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const tabMountRef = useRef(true);

  const filteredScans = useMemo(() => {
    const source =
      activeTab === "attention" ? attentionScans : activeTab === "ready" ? readyScans : scans;
    const q = queueFilter.trim().toLowerCase();
    if (!q) return source.slice(0, activeTab === "all" ? 8 : 6);
    return source
      .filter((s) => {
        const host = extractHostname(s.siteUrl).toLowerCase();
        const title = cleanManualTitle(s.title, host).toLowerCase();
        const owner = s.owner?.username?.toLowerCase() ?? "";
        return host.includes(q) || title.includes(q) || owner.includes(q);
      })
      .slice(0, 8);
  }, [activeTab, attentionScans, readyScans, scans, queueFilter]);

  // Calibrated 180deg studio readiness dial math (cx=100, cy=104, r=74)
  const dialR = 74;
  const dialArc = Math.PI * dialR;
  const dialOffset = dialArc * (1 - readinessPct / 100);
  const tipAngle = Math.PI - (readinessPct / 100) * Math.PI;
  const tipX = Number((100 + dialR * Math.cos(tipAngle)).toFixed(2));
  const tipY = Number((104 - dialR * Math.sin(tipAngle)).toFixed(2));

  // Smooth GSAP Instrument Dial Sweep & Counter Glide
  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      const ticks = root.querySelectorAll<SVGLineElement>(".sc-dial-tick");
      if (ticks.length > 0) {
        gsap.fromTo(
          ticks,
          { opacity: 0 },
          {
            opacity: 1,
            duration: 0.28,
            stagger: 0.01,
            delay: 0.06,
            ease: "power2.out",
          },
        );
      }

      const arcEl = root.querySelector<SVGPathElement>(".sc-gauge-arc");
      const tipEl = root.querySelector<SVGCircleElement>(".sc-gauge-tip");
      const pctEl = root.querySelector<HTMLElement>(".sc-gauge-pct");

      if (readinessDenom > 0) {
        const progress = { val: 0 };
        if (arcEl) {
          gsap.fromTo(
            arcEl,
            { strokeDashoffset: dialArc },
            { strokeDashoffset: dialOffset, duration: 0.65, delay: 0.08, ease: "power3.out" },
          );
        }
        gsap.to(progress, {
          val: readinessPct,
          duration: 0.65,
          delay: 0.08,
          ease: "power3.out",
          onUpdate: () => {
            if (tipEl) {
              const ang = Math.PI - (progress.val / 100) * Math.PI;
              tipEl.setAttribute("cx", (100 + dialR * Math.cos(ang)).toFixed(2));
              tipEl.setAttribute("cy", (104 - dialR * Math.sin(ang)).toFixed(2));
            }
            if (pctEl) {
              pctEl.textContent = `${Math.round(progress.val)}%`;
            }
          },
        });
      }

      // Smooth roll-up for numeric vitals
      const counters = root.querySelectorAll<HTMLElement>("[data-count-to]");
      counters.forEach((el, idx) => {
        const target = Number(el.dataset.countTo || "0");
        if (!Number.isFinite(target) || target <= 0) return;
        const obj = { n: 0 };
        gsap.to(obj, {
          n: target,
          duration: 0.72,
          delay: 0.1 + idx * 0.04,
          ease: "power3.out",
          onUpdate: () => {
            el.textContent = Math.round(obj.n).toLocaleString();
          },
        });
      });
    }, root);

    return () => ctx.revert();
  }, [dialArc, dialOffset, readinessDenom, readinessPct]);

  // Smooth Morph Glide when switching queue tabs or filtering
  useEffect(() => {
    if (tabMountRef.current) {
      tabMountRef.current = false;
      return;
    }
    const deck = deckRef.current;
    if (!deck || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const cards = deck.querySelectorAll<HTMLElement>(".sc-spatial-card, .sc-role-card, .sc-empty-surface");
    if (cards.length === 0) return;

    gsap.fromTo(
      cards,
      { y: 12, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.42,
        stagger: 0.035,
        ease: "power3.out",
        overwrite: "auto",
        clearProps: "transform,opacity",
      },
    );
  }, [activeTab, queueFilter]);

  const allInfraHealthy = developerSystem
    ? (developerSystem.worker.available ? developerSystem.worker.running : true) &&
      developerSystem.queue.connected &&
      developerSystem.storage.credentialsVaultReady
    : true;

  const wdCount = developerSystem?.telemetry.usersByRole.web_designer ?? adminOps?.usersByRole.web_designer ?? 0;
  const admCount = developerSystem?.telemetry.usersByRole.admin ?? adminOps?.usersByRole.admin ?? 0;

  return (
    <div ref={rootRef} className="sc-dash-flow">
      {/* ================= BAND 1: WARM WELCOME + FOCUSED 3-COLUMN LEDGER ================= */}
      <section className="sc-vitals-ribbon" aria-label="Workspace summary">
        <div className="sc-welcome-bar">
          <div className="sc-welcome-main">
            <div className="sc-welcome-title-row">
              <h2 className="sc-welcome-title">
                {welcomeMeta.greeting}, {displayName}
              </h2>
              <span className="sc-welcome-role">{roleLabel[user.role]}</span>
            </div>
            <p className="sc-welcome-sub">
              {attentionCount > 0
                ? `${attentionCount} manual${attentionCount === 1 ? " needs" : "s need"} follow-up before handover`
                : completedCount > 0
                  ? "All client guidebooks are ready to review and export"
                  : "Ready to capture your first WordPress guidebook"}
            </p>
          </div>

          {welcomeMeta.dateLabel && (
            <span className="sc-welcome-date">{welcomeMeta.dateLabel}</span>
          )}
        </div>

        <div className="sc-vitals-strip cols-3">
          <div className="sc-vital-item">
            <div className="sc-vital-head">
              <span className="sc-vital-label">Ready manuals</span>
              <span className="sc-vital-sub">
                {readinessDenom > 0 ? `${readinessPct}% export ready` : "No manuals yet"}
              </span>
            </div>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num" data-count-to={completedCount}>{completedCount}</strong>
              {readinessDenom > 0 && <span className="sc-vital-unit">of {readinessDenom}</span>}
            </div>
          </div>

          <div className="sc-vital-item">
            <div className="sc-vital-head">
              <span className="sc-vital-label">Needs follow-up</span>
              <span className="sc-vital-sub">
                {attentionCount > 0
                  ? [
                      partialCount > 0 ? `${partialCount} missing figures` : "",
                      blockedCount + failedCount > 0 ? `${blockedCount + failedCount} blocked` : "",
                      activeScanCount > 0 ? `${activeScanCount} running` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "No open issues"}
              </span>
            </div>
            <div className="sc-vital-val-row">
              <strong
                className={`sc-vital-num ${attentionCount > 0 ? "is-alert" : "is-quiet"}`}
                data-count-to={attentionCount}
              >
                {attentionCount}
              </strong>
            </div>
          </div>

          {canManageTeam ? (
            <Link href="/team" className="sc-vital-item sc-vital-link">
              <div className="sc-vital-head">
                <span className="sc-vital-label">Team</span>
                <span className="sc-vital-sub">
                  {wdCount} designer{wdCount === 1 ? "" : "s"} · {admCount} admin{admCount === 1 ? "" : "s"}
                </span>
              </div>
              <div className="sc-vital-val-row">
                <strong className="sc-vital-num" data-count-to={visibleTeamTotal}>{visibleTeamTotal}</strong>
                <span className="sc-vital-unit">members</span>
                <span className="sc-vital-arrow" aria-hidden="true">→</span>
              </div>
            </Link>
          ) : (
            <Link href="/guidebooks" className="sc-vital-item sc-vital-link">
              <div className="sc-vital-head">
                <span className="sc-vital-label">My guidebooks</span>
                <span className="sc-vital-sub">
                  {totalScans > 0 ? "Captured client sites" : "Start your first capture"}
                </span>
              </div>
              <div className="sc-vital-val-row">
                <strong className="sc-vital-num" data-count-to={totalScans}>{totalScans}</strong>
                <span className="sc-vital-unit">manual{totalScans === 1 ? "" : "s"}</span>
                <span className="sc-vital-arrow" aria-hidden="true">→</span>
              </div>
            </Link>
          )}
        </div>
      </section>

      {/* ================= BAND 2: ASYMMETRIC SCULPTURAL BENTO ================= */}
      <section className="sc-bento-stage" aria-label="Readiness instrument and priority folios">
        {/* LEFT: Pure Porcelain Top-Notched Braun-Grade Readiness Instrument */}
        <article className="sc-instrument-card">
          <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
            <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
          </svg>

          <div className="sc-instrument-head">
            <h3 className="sc-section-title">Handover readiness</h3>
            <Link href="/guidebooks" className="sc-quiet-link">
              Library <ArrowRightIcon />
            </Link>
          </div>

          <div className="sc-gauge-stage">
            <svg className="sc-gauge-svg" viewBox="0 0 200 118" aria-label={`Handover readiness ${readinessPrecise}`}>
              {/* Precision calibrated tick marks */}
              {DIAL_TICKS.map((tk) => (
                <line
                  key={tk.idx}
                  className="sc-dial-tick"
                  x1={tk.x1}
                  y1={tk.y1}
                  x2={tk.x2}
                  y2={tk.y2}
                  stroke={tk.isMajor ? "rgba(25, 23, 21, 0.24)" : "rgba(25, 23, 21, 0.1)"}
                  strokeWidth={tk.isMajor ? "1.3" : "1"}
                  strokeLinecap="round"
                />
              ))}

              {/* Quiet warm linen arc track */}
              <path
                d="M 26 104 A 74 74 0 0 1 174 104"
                fill="none"
                stroke="#ece8df"
                strokeWidth="10"
                strokeLinecap="round"
              />

              {/* Calm Archival Emerald verified readiness arc */}
              {readinessDenom > 0 && completedCount > 0 && (
                <path
                  d="M 26 104 A 74 74 0 0 1 174 104"
                  fill="none"
                  stroke="#14845a"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={dialArc}
                  strokeDashoffset={dialOffset}
                  className="sc-gauge-arc"
                />
              )}

              {/* Surgical Shinjiru Crimson live indicator tip when captures exist */}
              {readinessDenom > 0 && (
                <circle className="sc-gauge-tip" cx={tipX} cy={tipY} r="5.5" fill="#ffffff" stroke="#c90019" strokeWidth="2.5" />
              )}
            </svg>

            <div className="sc-gauge-center">
              <strong className="sc-gauge-pct">{readinessDenom > 0 ? `${readinessPct}%` : "—"}</strong>
              <span className="sc-gauge-sub">
                {readinessDenom > 0 ? `${completedCount} of ${readinessDenom} verified` : "No manuals yet"}
              </span>
            </div>
          </div>

          <div className="sc-instrument-rows">
            <div className="sc-inst-row">
              <span className="sc-inst-label">Ready PDF</span>
              <strong className="sc-inst-num">{completedCount}</strong>
            </div>

            {isDeveloper ? (
              <>
                <div className="sc-inst-row">
                  <span className="sc-inst-label">Missing figures</span>
                  <strong className="sc-inst-num">{partialCount}</strong>
                </div>
                <div className="sc-inst-row">
                  <span className="sc-inst-label">Blocked or failed</span>
                  <strong className="sc-inst-num">{blockedCount + failedCount}</strong>
                </div>
                <div className="sc-inst-row">
                  <span className="sc-inst-label">Active or stopped</span>
                  <strong className="sc-inst-num">{activeScanCount + cancelledCount}</strong>
                </div>
              </>
            ) : (
              <div className="sc-inst-row">
                <span className="sc-inst-label">Needs follow-up</span>
                <strong className="sc-inst-num">{attentionCount}</strong>
              </div>
            )}
          </div>
        </article>

        {/* RIGHT: Product-Native Physical A4 Handover Folio Shelf */}
        <div className="sc-bento-right">
          <div className="sc-folders-block">
            <div className="sc-section-bar">
              <div>
                <h3 className="sc-section-title">Priority handover folios</h3>
                <span className="sc-section-hint">
                  {isDeveloper
                    ? "Active captures, partial runs, and latest verified manuals"
                    : "Client manuals awaiting review and ready for delivery"}
                </span>
              </div>
              <Link href="/guidebooks" className="sc-quiet-link">
                View archive <ArrowRightIcon />
              </Link>
            </div>

            {folderDeckScans.length === 0 ? (
              <div className="sc-folio-empty">
                <div className="sc-folio-empty-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22V5.5Z" />
                    <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
                  </svg>
                </div>
                <div className="sc-folio-empty-copy">
                  <strong>No client guidebooks yet</strong>
                  <p>Connect a live WordPress site to capture its screens and generate your first A4 handover manual.</p>
                </div>
                <Link href="/scan" className="sc-bezel-cta">
                  <span>Connect first site</span>
                  <ArrowRightIcon />
                </Link>
              </div>
            ) : (
              <div className="sc-folder-grid">
                {folderDeckScans.map((scan) => {
                  const host = extractHostname(scan.siteUrl);
                  const displayTitle = cleanManualTitle(scan.title, host);
                  const titleMatchesHost = displayTitle.toLowerCase() === host.toLowerCase();
                  const monogram = displayTitle.charAt(0).toUpperCase() || "W";
                  const tone = getToneForStatus(scan.status);
                  const parsedErr =
                    scan.errorCode || scan.errorMessage
                      ? parseScanErrorMessage(scan.errorCode || scan.status, scan.errorMessage || "")
                      : null;
                  const missingTotal = parsedErr ? parsedErr.items.length + parsedErr.moreCount : 0;

                  const targetHref = !isTerminal(scan.status)
                    ? `/scans/${scan.id}/monitor`
                    : scan.status === "partial"
                      ? `/scans/${scan.id}/missing-figures`
                      : `/scans/${scan.id}/guidebook`;
                  const statusText = !isTerminal(scan.status)
                    ? "Running"
                    : scan.status === "completed"
                      ? "Ready"
                      : scan.status === "partial"
                        ? "Needs review"
                        : "Action needed";

                  return (
                    <Link key={scan.id} href={targetHref} className="sc-folio-card">
                      {/* Sculpted organic curved folder-ear tab */}
                      <span className="sc-folio-ear">
                        <span>{statusText}</span>
                        <svg className="sc-folio-ear-curve" viewBox="0 0 22 26" fill="none" preserveAspectRatio="none" aria-hidden="true">
                          <path d="M0 0 C8 0 12 26 22 26 L0 26 Z" fill="var(--sc-surface)" />
                          <path d="M0 0.5 C8 0.5 12 25.5 22 25.5" stroke="var(--sc-hairline)" strokeWidth="1" fill="none" />
                        </svg>
                      </span>

                      <div className="sc-folio-sheet">
                        <div className="sc-folio-content">
                          <div className="sc-folio-header">
                            <span className="sc-folio-emblem" aria-hidden="true">{monogram}</span>
                            <div className="sc-folio-ident">
                              <strong className="sc-folio-title" title={displayTitle}>
                                {displayTitle}
                              </strong>
                              <span className="sc-folio-host" title={scan.siteUrl}>
                                {titleMatchesHost ? "WordPress manual" : host}
                              </span>
                            </div>
                          </div>

                          <p className="sc-folio-note">
                            {summarizeAdminIssue(scan.status, parsedErr?.headline, missingTotal)}
                          </p>

                          <div className="sc-folio-foot">
                            <span className="sc-folio-date">
                              {formatDayShort(scan.createdAt)}
                              {isDeveloper ? ` · ${scan.screensCount} fig` : ""}
                            </span>
                            <span className="sc-folio-pill">
                              {scan.status === "completed"
                                ? "Open"
                                : scan.status === "partial"
                                  ? "Repair"
                                  : "Inspect"}{" "}
                              <ArrowRightIcon />
                            </span>
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* DEVELOPER-ONLY: Quiet Rhythm Chart & 4-Node Infrastructure Grid */}
          {isDeveloper && developerSystem && (
            <div className="sc-rhythm-row has-runtime">
              <article className="sc-rhythm-card">
                <div className="sc-section-bar">
                  <div>
                    <h3 className="sc-section-title">Capture rhythm</h3>
                    <span className="sc-section-hint">Daily captures across recent activity</span>
                  </div>
                  {dayBuckets[activeBarIdx] && (
                    <span className="sc-rhythm-callout">
                      {dayBuckets[activeBarIdx].label} · {dayBuckets[activeBarIdx].total} run
                      {dayBuckets[activeBarIdx].total === 1 ? "" : "s"} ({dayBuckets[activeBarIdx].completed} ready)
                    </span>
                  )}
                </div>

                {dayBuckets.length === 0 ? (
                  <div className="sc-rhythm-empty">
                    <span>Daily bars appear once captures are recorded</span>
                  </div>
                ) : (
                  <div className="sc-pill-bars" role="img" aria-label="Daily capture volume">
                    {dayBuckets.map((bucket, idx) => {
                      const heightPct = Math.max(18, Math.round((bucket.total / maxBucketTotal) * 100));
                      const isPeak = idx === activeBarIdx;
                      return (
                        <button
                          key={bucket.key}
                          type="button"
                          className={`sc-bar-col ${isPeak ? "is-active" : ""}`}
                          onMouseEnter={() => setHoveredBarIdx(idx)}
                          onFocus={() => setHoveredBarIdx(idx)}
                          onClick={() => setHoveredBarIdx(idx)}
                          aria-label={`${bucket.label}: ${bucket.total} captures, ${bucket.completed} ready`}
                        >
                          <div className="sc-bar-track">
                            <div className="sc-bar-fill" style={{ height: `${heightPct}%` }}>
                              {isPeak && <span className="sc-bar-val">{bucket.total}</span>}
                            </div>
                          </div>
                          <span className="sc-bar-day">{bucket.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </article>

              <article className="sc-runtime-card" aria-label="Runtime nodes">
                <div className="sc-section-bar">
                  <div>
                    <h3 className="sc-section-title">Runtime nodes</h3>
                    <span className="sc-section-hint">
                      {allInfraHealthy ? "All services healthy" : "Service check required"}
                    </span>
                  </div>
                  <Link href="/worker" className="sc-quiet-link">
                    Engine <ArrowRightIcon />
                  </Link>
                </div>

                <div className="sc-node-grid">
                  <div className="sc-node-tile">
                    <div className="sc-node-head">
                      <span className="sc-node-label">Playwright worker</span>
                    </div>
                    <strong className="sc-node-val">
                      {developerSystem.worker.running ? formatUptime(developerSystem.worker.startedAt) : "Offline"}
                    </strong>
                    <span className="sc-node-meta">
                      {developerSystem.runtimeConfig.workerConcurrency} slot · {developerSystem.runtimeConfig.browserMode}
                    </span>
                  </div>

                  <div className="sc-node-tile">
                    <div className="sc-node-head">
                      <span className="sc-node-label">BullMQ queue</span>
                    </div>
                    <strong className="sc-node-val">
                      {developerSystem.queue.active + activeScanCount} active
                    </strong>
                    <span className="sc-node-meta">
                      {developerSystem.queue.waiting} wait · {developerSystem.queue.failed} failed
                    </span>
                  </div>

                  <div className="sc-node-tile">
                    <div className="sc-node-head">
                      <span className="sc-node-label">PostgreSQL</span>
                    </div>
                    <strong className="sc-node-val">{developerSystem.telemetry.dbLatencyMs} ms</strong>
                    <span className="sc-node-meta">{developerSystem.telemetry.safetyBlocks} safety blocks</span>
                  </div>

                  <div className="sc-node-tile">
                    <div className="sc-node-head">
                      <span className="sc-node-label">MinIO vault</span>
                    </div>
                    <strong className="sc-node-val">
                      {developerSystem.storage.credentialsVaultReady ? "AES-256" : "Key missing"}
                    </strong>
                    <span className="sc-node-meta">{developerSystem.storage.bucket}</span>
                  </div>
                </div>
              </article>
            </div>
          )}
        </div>
      </section>

      {/* ================= BAND 3: ENGINEERED HANDOVER QUEUE (TABS + INSTANT INLINE FILTER) ================= */}
      {(isDeveloper || scans.length > 0) && (
      <section className="sc-flow-section" aria-label="Handover queue">
        <div className="sc-flow-head">
          <div className="sc-filter-pills" role="tablist" aria-label="Filter guidebooks">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "attention"}
              className={`sc-filter-pill ${activeTab === "attention" ? "active" : ""}`}
              onClick={() => setActiveTab("attention")}
            >
              <span>Needs follow-up</span>
              <span className="sc-pill-count">{attentionScans.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ready"}
              className={`sc-filter-pill ${activeTab === "ready" ? "active" : ""}`}
              onClick={() => setActiveTab("ready")}
            >
              <span>Ready for handover</span>
              <span className="sc-pill-count">{readyScans.length}</span>
            </button>
            {isDeveloper && (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "all"}
                  className={`sc-filter-pill ${activeTab === "all" ? "active" : ""}`}
                  onClick={() => setActiveTab("all")}
                >
                  <span>All captures</span>
                  <span className="sc-pill-count">{scans.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "team"}
                  className={`sc-filter-pill ${activeTab === "team" ? "active" : ""}`}
                  onClick={() => setActiveTab("team")}
                >
                  <span>Team &amp; roles</span>
                  <span className="sc-pill-count">{visibleTeamTotal}</span>
                </button>
              </>
            )}
          </div>

          <div className="sc-flow-tools">
            {activeTab !== "team" && (
              <div className="sc-inline-filter">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
                <input
                  type="text"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value)}
                  placeholder="Filter client or domain"
                  aria-label="Filter list by client name or domain"
                />
                {queueFilter && (
                  <button
                    type="button"
                    className="sc-inline-clear"
                    onClick={() => setQueueFilter("")}
                    aria-label="Clear filter"
                  >
                    ×
                  </button>
                )}
              </div>
            )}

            <Link href="/guidebooks" className="sc-quiet-link">
              All guidebooks <ArrowRightIcon />
            </Link>
          </div>
        </div>

        <div ref={deckRef}>
        {activeTab === "team" && isDeveloper ? (
          <div className="sc-team-matrix">
            {developerSystem && (
              <div className="sc-role-card">
                <div className="sc-role-head">
                  <h4 className="sc-role-title">Developers</h4>
                  <strong className="sc-role-num">{developerSystem.telemetry.usersByRole.developer}</strong>
                </div>
                <p className="sc-role-desc">Infrastructure telemetry, Playwright worker controls, and role management</p>
                <Link href="/team" className="sc-pill-btn">
                  Manage access <ArrowRightIcon />
                </Link>
              </div>
            )}

            <div className="sc-role-card">
              <div className="sc-role-head">
                <h4 className="sc-role-title">Administrators</h4>
                <strong className="sc-role-num">{admCount}</strong>
              </div>
              <p className="sc-role-desc">Workspace guidebooks, handover QA review, audit logs, and team provisioning</p>
              <Link href="/team" className="sc-pill-btn">
                Manage access <ArrowRightIcon />
              </Link>
            </div>

            <div className="sc-role-card">
              <div className="sc-role-head">
                <h4 className="sc-role-title">Web designers</h4>
                <strong className="sc-role-num">{wdCount}</strong>
              </div>
              <p className="sc-role-desc">Connect live WordPress builds, repair missing figures, and export A4 PDFs</p>
              <Link href="/team/new" className="sc-pill-btn">
                Add designer <ArrowRightIcon />
              </Link>
            </div>
          </div>
        ) : filteredScans.length === 0 ? (
          <div className="sc-empty-surface">
            <p>
              {queueFilter
                ? `No guidebooks matching “${queueFilter}” in this view`
                : activeTab === "attention"
                  ? "No blocked, failed, or incomplete guidebooks need follow-up right now"
                  : "No guidebooks in this view yet"}
            </p>
            {queueFilter && (
              <button type="button" className="sc-pill-btn" onClick={() => setQueueFilter("")}>
                Clear filter
              </button>
            )}
          </div>
        ) : (
          <div className="sc-spatial-grid">
            {filteredScans.map((scan) => {
              const host = extractHostname(scan.siteUrl);
              const displayTitle = cleanManualTitle(scan.title, host);
              const tone = getToneForStatus(scan.status);
              const parsedErr =
                scan.errorCode || scan.errorMessage
                  ? parseScanErrorMessage(scan.errorCode || scan.status, scan.errorMessage || "")
                  : null;
              const missingTotal = parsedErr ? parsedErr.items.length + parsedErr.moreCount : 0;

              const targetHref = !isTerminal(scan.status)
                ? `/scans/${scan.id}/monitor`
                : scan.status === "partial"
                  ? `/scans/${scan.id}/missing-figures`
                  : `/scans/${scan.id}/guidebook`;

              const actionLabel = !isTerminal(scan.status)
                ? "Live monitor"
                : scan.status === "completed"
                  ? "Open manual"
                  : scan.status === "partial"
                    ? "Repair figures"
                    : "Inspect";

              return (
                <article key={scan.id} className="sc-spatial-card">
                  <div className="sc-card-top">
                    <div className="sc-card-ident">
                      <strong className="sc-card-title" title={displayTitle}>
                        {displayTitle}
                      </strong>
                      <span className="sc-card-host" title={scan.siteUrl}>
                        {host}
                      </span>
                    </div>
                    <span className={`sc-status-chip chip-${tone}`}>
                      {!isTerminal(scan.status)
                        ? "Running"
                        : scan.status === "completed"
                          ? "Ready"
                          : scan.status === "partial"
                            ? "Needs review"
                            : scan.status === "cancelled"
                              ? "Stopped"
                              : "Action needed"}
                    </span>
                  </div>

                  {isDeveloper && parsedErr ? (
                    <div className="sc-card-note">
                      {scan.errorCode && <code className="sc-err-tag">{scan.errorCode}</code>}
                      <p>
                        {parsedErr.items.length > 0
                          ? `${summarizeError(parsedErr.headline)} · ${missingTotal} missing`
                          : summarizeError(parsedErr.headline)}
                      </p>
                      {scan.errorMessage && cleanErrorText(scan.errorMessage).length > 140 && (
                        <details className="sc-err-trace">
                          <summary>Full trace</summary>
                          <pre>{cleanErrorText(scan.errorMessage)}</pre>
                        </details>
                      )}
                    </div>
                  ) : (
                    <p className="sc-card-summary">
                      {summarizeAdminIssue(scan.status, parsedErr?.headline, missingTotal)}
                    </p>
                  )}

                  <div className="sc-card-foot">
                    <span className="sc-card-meta">
                      {isDeveloper ? `${scan.screensCount} screens · ` : ""}
                      {formatDate(scan.createdAt)}
                      {scan.owner ? ` · ${formatDisplayName(scan.owner.username)}` : ""}
                    </span>
                    <Link href={targetHref} className="sc-card-action">
                      <span>{actionLabel}</span>
                      <ArrowRightIcon />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </div>
      </section>
      )}

      {/* ================= DEVELOPER-ONLY: QUIET PORCELAIN AUDIT DOCK ================= */}
      {isDeveloper && (
        <footer className="sc-timeline-dock" aria-label="Recent system activity">
          <div className="sc-dock-lead">
            <span className="sc-dock-label">Audit stream</span>
          </div>

          <div className="sc-dock-events">
            {recentAuditEvents.length === 0 ? (
              <span className="sc-dock-empty">No audit events recorded yet</span>
            ) : (
              recentAuditEvents.slice(0, 3).map((ev) => (
                <div key={ev.id} className="sc-dock-tick">
                  <span className="sc-tick-action">{formatAuditAction(ev.action)}</span>
                  <span className="sc-tick-meta">
                    {formatDisplayName(ev.actorUsername)} · {formatDayShort(ev.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>

          <Link href="/activity" className="sc-pill-btn">
            Full timeline <ArrowRightIcon />
          </Link>
        </footer>
      )}
    </div>
  );
}
