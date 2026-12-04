"use client";

import { useMemo, useState } from "react";
import { useScanReport } from "./ScanReportContext";

type StepFilter = "all" | "verified" | "healed" | "issues";

interface StageTimingItem {
  stage: string;
  ms: number;
}

interface MemoryProfile {
  rssMb?: number;
  heapMb?: number;
  hostAvailableMb?: number;
  hostTotalMb?: number;
  swapUsedPercent?: number;
  swapTotalMb?: number;
  swapFreeMb?: number;
}

const STAGE_LABELS: Record<string, string> = {
  auth: "Sign-in & auth",
  warmup: "Browser warmup",
  "discovery-api": "REST discovery",
  "discovery-dom": "DOM discovery",
  "discovery-elementor-url": "Elementor lookup",
  planning: "Capture planning",
  "capture-all": "Screenshot capture",
  extract: "Evidence extraction",
  understanding: "Site understanding",
  synthesis: "Guidebook synthesis",
  quality: "Quality checks",
};

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "<0.1s";
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = Math.round(totalSec % 60);
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

function formatMemoryMb(mb?: number): string {
  if (typeof mb !== "number" || !Number.isFinite(mb)) return "—";
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

function parseProfileData(profileEvent?: { message?: string; metadata?: Record<string, unknown> }) {
  if (!profileEvent) return null;
  const md = (profileEvent.metadata || {}) as {
    timings?: StageTimingItem[];
    memory?: MemoryProfile;
  };
  let timings: StageTimingItem[] = Array.isArray(md.timings)
    ? md.timings.filter((t) => t && typeof t.stage === "string" && typeof t.ms === "number")
    : [];

  // Fallback parser for older records without structured metadata
  if (timings.length === 0 && profileEvent.message) {
    const match = profileEvent.message.match(/Stage timings:\s*([^.]+)\./i);
    if (match) {
      timings = match[1]
        .split(",")
        .map((part) => {
          const [stage, rawVal] = part.trim().split("=");
          const sec = Number.parseFloat((rawVal || "").replace(/s$/i, ""));
          return stage && Number.isFinite(sec) ? { stage: stage.trim(), ms: sec * 1000 } : null;
        })
        .filter((x): x is StageTimingItem => Boolean(x));
    }
  }

  const memory = md.memory && typeof md.memory === "object" ? md.memory : null;
  if (timings.length === 0 && !memory) return null;
  const totalMs = timings.reduce((sum, t) => sum + Math.max(0, t.ms), 0);
  return { timings, memory, totalMs };
}

function formatTimings(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([, v]) => typeof v === "number" && Number.isFinite(v))
    .map(([k, v]) => `${k} ${Math.round(v as number).toLocaleString()}ms`);
  return entries.join(" · ");
}

export default function ScanSafetyLogTab() {
  const { snapshot } = useScanReport();
  const [filter, setFilter] = useState<StepFilter>("all");

  const stepEvents = useMemo(
    () =>
      (snapshot.recentFindings || []).filter((f) =>
        [
          "step_audit",
          "step_failed",
          "annotation_failed",
          "empty_annotation",
          "capture_rescue",
          "recapture_failed",
        ].includes(f.kind),
      ),
    [snapshot.recentFindings],
  );

  const profileEvent = (snapshot.recentFindings || []).find((f) => f.kind === "scan_profile");
  const profileData = useMemo(() => parseProfileData(profileEvent), [profileEvent]);
  const meaningfulTimings = useMemo(
    () => (profileData?.timings || []).filter((t) => t.ms >= 100),
    [profileData],
  );
  const maxStageMs = useMemo(
    () => meaningfulTimings.reduce((m, t) => Math.max(m, t.ms), 1),
    [meaningfulTimings],
  );

  const classified = useMemo(
    () =>
      stepEvents.map((ev) => {
        const md = (ev.metadata || {}) as Record<string, unknown>;
        const aiInfo = (md.ai || {}) as Record<string, unknown>;
        const isError = ev.severity === "error" || ev.kind === "step_failed";
        const isHealed = !isError && Boolean(md.somTakeover || aiInfo.somTakeover);
        const isWarn = !isError && !isHealed && ev.severity === "warning";
        const bucket: Exclude<StepFilter, "all"> = isError || isWarn ? "issues" : isHealed ? "healed" : "verified";
        const statusText = isError ? "Failed" : isHealed ? "AI healed" : isWarn ? "Warning" : "Verified";
        const tone = isError ? "is-err" : isHealed ? "is-warn" : isWarn ? "is-warn" : "is-ok";
        return { ev, md, aiInfo, bucket, statusText, tone };
      }),
    [stepEvents],
  );

  const verifiedCount = classified.filter((c) => c.bucket === "verified").length;
  const healedCount = classified.filter((c) => c.bucket === "healed").length;
  const issueCount = classified.filter((c) => c.bucket === "issues").length;
  const blockedLinks = snapshot.recentLinks.filter((l) => Boolean(l.skipReason)).length;

  const visibleSteps = useMemo(
    () => (filter === "all" ? classified : classified.filter((c) => c.bucket === filter)),
    [classified, filter],
  );

  return (
    <section className="sr-diag-stage" aria-label="Safety and execution log">
      <div className="sr-diag-head">
        <h2>Execution and safety log</h2>
        <p>
          Step-by-step trace of Playwright actions, AI vision checks, and read-only navigation guards.
        </p>
      </div>

      <div className="sr-ledger cols-4">
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Verified steps</span>
          <strong className="sr-ledger-val">{verifiedCount}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">AI healed</span>
          <strong className="sr-ledger-val">{healedCount}</strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Warnings and failures</span>
          <strong className={`sr-ledger-val ${issueCount > 0 ? "is-alert" : "is-quiet"}`}>
            {issueCount}
          </strong>
        </div>
        <div className="sr-ledger-cell">
          <span className="sr-ledger-label">Guarded links</span>
          <div className="sr-ledger-row">
            <strong className="sr-ledger-val">{snapshot.recentLinks.length}</strong>
            {blockedLinks > 0 && <span className="sr-ledger-unit">{blockedLinks} blocked</span>}
          </div>
        </div>
      </div>

      {profileData && (
        <article className="sr-panel">
          <header className="sr-panel-head">
            <div>
              <h3>Runtime profile</h3>
              <p>Pipeline stage durations and worker memory snapshot at scan completion</p>
            </div>
            {profileData.totalMs > 0 && (
              <span className="sr-meta-count">
                {formatDurationMs(profileData.totalMs)} total
              </span>
            )}
          </header>

          <div className="sr-profile-grid">
            {meaningfulTimings.length > 0 && (
              <div className="sr-profile-col">
                <span className="sr-profile-kicker">Stage timings</span>
                <div className="sr-timing-list">
                  {meaningfulTimings.map((t) => {
                    const pct = Math.max(4, Math.round((t.ms / maxStageMs) * 100));
                    const isLongest = t.ms === maxStageMs;
                    return (
                      <div key={t.stage} className="sr-timing-row">
                        <span className="sr-timing-name">
                          {STAGE_LABELS[t.stage] || t.stage}
                        </span>
                        <span className="sr-timing-track" aria-hidden="true">
                          <span
                            className={`sr-timing-fill ${isLongest ? "is-lead" : ""}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                        <span className="sr-timing-val">{formatDurationMs(t.ms)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {profileData.memory && (
              <div className="sr-profile-col">
                <span className="sr-profile-kicker">Memory snapshot</span>
                <dl className="sr-mem-list">
                  <div className="sr-mem-row">
                    <dt>Worker RSS</dt>
                    <dd>
                      <strong>{formatMemoryMb(profileData.memory.rssMb)}</strong>
                      {typeof profileData.memory.heapMb === "number" && (
                        <span> · heap {formatMemoryMb(profileData.memory.heapMb)}</span>
                      )}
                    </dd>
                  </div>
                  <div className="sr-mem-row">
                    <dt>Host available</dt>
                    <dd>
                      <strong>{formatMemoryMb(profileData.memory.hostAvailableMb)}</strong>
                      {typeof profileData.memory.hostTotalMb === "number" && (
                        <span> of {formatMemoryMb(profileData.memory.hostTotalMb)}</span>
                      )}
                    </dd>
                  </div>
                  <div className="sr-mem-row">
                    <dt>Swap usage</dt>
                    <dd>
                      <strong>
                        {typeof profileData.memory.swapUsedPercent === "number"
                          ? `${profileData.memory.swapUsedPercent}%`
                          : "—"}
                      </strong>
                      {typeof profileData.memory.swapTotalMb === "number" &&
                        typeof profileData.memory.swapFreeMb === "number" && (
                          <span>
                            {" "}
                            · {formatMemoryMb(profileData.memory.swapTotalMb - profileData.memory.swapFreeMb)} of{" "}
                            {formatMemoryMb(profileData.memory.swapTotalMb)}
                          </span>
                        )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </article>
      )}

      {/* EXECUTION TRACE TABLE */}
      <article className="sr-panel">
        <header className="sr-panel-head">
          <div>
            <h3>Worker and Vision AI trace</h3>
            <p>DOM geometry checks, bounding boxes, and fallback verification verdicts per step</p>
          </div>

          <div className="sr-filter-bar" role="tablist" aria-label="Filter execution steps">
            {(
              [
                ["all", `All ${classified.length}`],
                ["verified", `Verified ${verifiedCount}`],
                ["healed", `AI healed ${healedCount}`],
                ["issues", `Issues ${issueCount}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`sr-filter-btn ${filter === key ? "is-active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="sr-table-wrap">
          <table className="sr-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Step</th>
                <th>Playwright and worker trace</th>
                <th>Vision verification</th>
              </tr>
            </thead>
            <tbody>
              {visibleSteps.map(({ ev, md, aiInfo, statusText, tone }) => {
                const stepLabel = String(md.stepId || md.title || ev.kind);
                const workerInfo = (md.worker || {}) as Record<string, unknown>;
                const pwInfo = (md.playwright || {}) as Record<string, unknown>;
                const verdict = (aiInfo.visionVerdict || md.visionVerdict) as
                  | { ok?: boolean; provider?: string; model?: string; latencyMs?: number; reason?: string }
                  | undefined;
                const el4Diag = (pwInfo.el4Diagnostics || md.el4Diagnostics) as Record<string, unknown> | undefined;
                const el6Diag = (pwInfo.el6Diagnostics || md.el6Diagnostics) as Record<string, unknown> | undefined;
                const fallbackErrors = Array.isArray(aiInfo.fallbackErrors)
                  ? (aiInfo.fallbackErrors as string[])
                  : [];
                const timingsText = formatTimings(workerInfo.timingsMs);
                const labels = Array.isArray(md.labels) ? (md.labels as string[]) : [];

                return (
                  <tr key={ev.id}>
                    <td>
                      <span className={`sr-status-bar ${tone}`}>{statusText}</span>
                    </td>
                    <td>
                      <code className="sr-step-code">{stepLabel}</code>
                      {typeof md.stepNumber === "number" && (
                        <div className="sr-sub-meta">Step #{md.stepNumber}</div>
                      )}
                    </td>
                    <td className="sr-trace-cell">
                      <div>
                        <strong>{String(md.boxesCount ?? pwInfo.boxesCount ?? 0)} boxes</strong>
                        {labels.length > 0 && <span className="sr-muted-inline"> · {labels.join(", ")}</span>}
                        <span className="sr-muted-inline"> · geometry </span>
                        <code className="sr-inline-code">
                          {String(md.geometryCheck || pwInfo.geometryCheck || "ok")}
                        </code>
                      </div>
                      {Boolean(workerInfo.mode || timingsText) && (
                        <div className="sr-sub-meta">
                          {String(workerInfo.mode || "worker")}
                          {timingsText ? ` · ${timingsText}` : ""}
                        </div>
                      )}
                      {el4Diag && String(md.section || "").includes("elementor-4") && (
                        <div className="sr-sub-meta">
                          Hero {String(el4Diag.heroKind || "?")} · top {String(el4Diag.heroDocTop ?? "?")}px
                          {typeof el4Diag.mediaThumbnailsLoaded === "number"
                            ? ` · media ${el4Diag.mediaThumbnailsLoaded}/${el4Diag.mediaThumbnailsTotal}`
                            : ""}
                        </div>
                      )}
                      {el6Diag && String(md.section || "").includes("elementor-6") && (
                        <div className="sr-sub-meta">
                          Key {String(el6Diag.stepKey || "?")}
                          {Array.isArray(el6Diag.notes) && (el6Diag.notes as string[]).length > 0
                            ? ` · ${(el6Diag.notes as string[]).join("; ")}`
                            : ""}
                        </div>
                      )}
                      {ev.kind === "step_failed" && <div className="sr-err-line">{ev.message}</div>}
                    </td>
                    <td className="sr-trace-cell">
                      {verdict ? (
                        <>
                          <div>
                            <strong>{verdict.provider || "AI"}</strong>{" "}
                            <code className="sr-inline-code">{verdict.model || "?"}</code>
                            {typeof verdict.latencyMs === "number" && (
                              <span className="sr-muted-inline sr-tabular"> · {verdict.latencyMs} ms</span>
                            )}
                            <span className={`sr-verdict-tag ${verdict.ok ? "is-ok" : "is-warn"}`}>
                              {verdict.ok ? "Pass" : "Fallback"}
                            </span>
                          </div>
                          {verdict.reason && <div className="sr-sub-meta">{verdict.reason}</div>}
                          {fallbackErrors.length > 0 && (
                            <div className="sr-sub-meta">Trail: {fallbackErrors.join(" · ")}</div>
                          )}
                        </>
                      ) : (
                        <span className="sr-muted-inline">
                          {md.somTakeover
                            ? "Vision Set-of-Mark recovery applied"
                            : "Deterministic DOM check"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {visibleSteps.length === 0 && (
                <tr>
                  <td colSpan={4} className="sr-empty-cell">
                    No execution traces match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>

      {/* LINK SAFETY & GUARD TABLE */}
      <article className="sr-panel">
        <header className="sr-panel-head">
          <div>
            <h3>Navigation and link guards</h3>
            <p>Read-only policy checks run before each WordPress navigation</p>
          </div>
          <span className="sr-meta-count">
            {snapshot.recentLinks.length} check{snapshot.recentLinks.length === 1 ? "" : "s"}
          </span>
        </header>

        <div className="sr-table-wrap">
          <table className="sr-table">
            <thead>
              <tr>
                <th>Result</th>
                <th>Scope</th>
                <th>Target</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.recentLinks.map((link) => {
                const isBlocked = Boolean(link.skipReason);
                const isOk = !isBlocked && link.ok === true;
                const tone = isBlocked ? "is-warn" : isOk ? "is-ok" : "is-err";
                const label = isBlocked
                  ? "Blocked"
                  : isOk
                    ? `Passed ${link.statusCode || "OK"}`
                    : `Failed ${link.statusCode || ""}`.trim();

                return (
                  <tr key={link.id}>
                    <td>
                      <span className={`sr-status-bar ${tone}`}>{label}</span>
                    </td>
                    <td className="sr-scope-cell">{link.scope}</td>
                    <td className="sr-url-cell" title={link.targetUrl}>
                      <code>{link.targetUrl}</code>
                    </td>
                    <td className="sr-muted-cell">
                      {link.skipReason || link.error || "Safe navigation"}
                    </td>
                  </tr>
                );
              })}
              {snapshot.recentLinks.length === 0 && (
                <tr>
                  <td colSpan={4} className="sr-empty-cell">
                    No navigation guard events recorded for this scan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
