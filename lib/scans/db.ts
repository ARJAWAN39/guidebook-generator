import { Pool, type PoolClient } from "pg";
import { databaseUrl } from "./config";
import { SCAN_SCHEMA_SQL } from "./schema";
import { verifyAccessToken } from "./crypto";
import type {
  CoverageReport,
  DiscoveredScreen,
  LinkCheck,
  ScanLimits,
  ScanProgress,
  ScanSnapshot,
  ScanStage,
  ScanStatus,
  TargetElement,
} from "./types";
import { EMPTY_PROGRESS } from "./types";

let pool: Pool | undefined;
let schemaPromise: Promise<void> | undefined;

function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl(),
      max: Number(process.env.DATABASE_POOL_SIZE || 10),
      ssl: process.env.DATABASE_SSL === "false" ? undefined : { rejectUnauthorized: false },
    });
  }
  return pool;
}

export function ensureSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = getPool()
      .query(SCAN_SCHEMA_SQL)
      .then(() => undefined)
      .catch((error) => {
        schemaPromise = undefined;
        throw error;
      });
  }
  return schemaPromise;
}

import type { AutomationPlan } from "../ai/planner";
import type { GuidebookOutput } from "../ai/synthesizer";
import type { SiteSystemUnderstanding } from "../ai/system-understanding";

export interface NewScanRecord {
  id: string;
  accessTokenHash: string;
  siteUrl: string;
  siteOrigin: string;
  prompt?: string;
  limits: ScanLimits;
  secretRef: string;
  expiresAt: Date;
  userId?: string;
}

export async function createScanRecord(scan: NewScanRecord): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO scans
      (id, access_token_hash, site_url, site_origin, prompt, status, stage, progress, limits, secret_ref, coverage, expires_at, user_id)
     VALUES ($1, $2, $3, $4, $5, 'queued', 'queued', $6, $7, $8, $9, $10, $11)`,
    [
      scan.id,
      scan.accessTokenHash,
      scan.siteUrl,
      scan.siteOrigin,
      scan.prompt || null,
      JSON.stringify(EMPTY_PROGRESS),
      JSON.stringify(scan.limits),
      scan.secretRef,
      JSON.stringify({ adapters: [], unsupportedAreas: [], partialReasons: [], expectedWorkflows: 0, capturedWorkflows: 0 }),
      scan.expiresAt,
      scan.userId || null,
    ],
  );
}

export async function deleteScanRecord(scanId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM scans WHERE id = $1", [scanId]);
}

export async function getScanWorkerRecord(scanId: string) {
  await ensureSchema();
  const result = await getPool().query("SELECT * FROM scans WHERE id = $1", [scanId]);
  return result.rows[0] as
    | {
        id: string;
        site_url: string;
        site_origin: string;
        prompt?: string;
        status: ScanStatus;
        stage: ScanStage;
        limits: ScanLimits;
        progress: ScanProgress;
        detected_components: string[];
        coverage: CoverageReport;
        automation_plan?: AutomationPlan;
        system_understanding?: SiteSystemUnderstanding;
        generated_guidebook?: GuidebookOutput;
        secret_ref: string;
        cancel_requested: boolean;
      }
    | undefined;
}

export async function assertScanAccess(scanId: string, token: string): Promise<void> {
  await ensureSchema();
  const result = await getPool().query("SELECT access_token_hash FROM scans WHERE id = $1", [scanId]);
  const row = result.rows[0] as { access_token_hash: string } | undefined;
  if (!row || !verifyAccessToken(token, row.access_token_hash)) {
    throw new Error("unauthorized");
  }
}

export async function updateScan(
  scanId: string,
  fields: {
    status?: ScanStatus;
    stage?: ScanStage;
    progress?: ScanProgress;
    title?: string;
    detectedComponents?: string[];
    coverage?: CoverageReport;
    automationPlan?: AutomationPlan;
    systemUnderstanding?: SiteSystemUnderstanding;
    generatedGuidebook?: GuidebookOutput;
    errorCode?: string | null;
    errorMessage?: string | null;
    started?: boolean;
    completed?: boolean;
  },
): Promise<void> {
  await ensureSchema();
  const assignments: string[] = ["updated_at = now()"];
  const values: unknown[] = [];
  const add = (sql: string, value?: unknown) => {
    assignments.push(value === undefined ? sql : `${sql} = $${values.push(value)}`);
  };

  if (fields.status) add("status", fields.status);
  if (fields.stage) add("stage", fields.stage);
  if (fields.progress) add("progress", JSON.stringify(fields.progress));
  if (fields.title !== undefined) add("title", fields.title);
  if (fields.detectedComponents) add("detected_components", JSON.stringify(fields.detectedComponents));
  if (fields.coverage) add("coverage", JSON.stringify(fields.coverage));
  if (fields.automationPlan) add("automation_plan", JSON.stringify(fields.automationPlan));
  if (fields.systemUnderstanding) add("system_understanding", JSON.stringify(fields.systemUnderstanding));
  if (fields.generatedGuidebook) add("generated_guidebook", JSON.stringify(fields.generatedGuidebook));
  if (fields.errorCode !== undefined) add("error_code", fields.errorCode);
  if (fields.errorMessage !== undefined) add("error_message", fields.errorMessage);
  if (fields.started) add("started_at = COALESCE(started_at, now())");
  if (fields.completed) add("completed_at = now()");

  values.push(scanId);
  await getPool().query(`UPDATE scans SET ${assignments.join(", ")} WHERE id = $${values.length}`, values);
}

export async function requestScanCancellation(scanId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("UPDATE scans SET cancel_requested = true, updated_at = now() WHERE id = $1", [scanId]);
}

export async function isCancellationRequested(scanId: string): Promise<boolean> {
  const result = await getPool().query("SELECT cancel_requested FROM scans WHERE id = $1", [scanId]);
  return Boolean(result.rows[0]?.cancel_requested);
}

/** Number of currently running scans (used to guard worker restarts). */
export async function countRunningScans(): Promise<number> {
  await ensureSchema();
  const result = await getPool().query("SELECT COUNT(*)::int AS count FROM scans WHERE status = 'running'");
  return result.rows[0]?.count || 0;
}

export interface ScreenRecord {
  id: string;
  scanId: string;
  url: string;
  canonicalUrl: string;
  title: string;
  screenType: string;
  adapter: string;
  signature: string;
  screenshotKey?: string;
  fullPageKey?: string;
  targets: TargetElement[];
  metadata: Record<string, unknown>;
}

export async function recordScreen(screen: ScreenRecord): Promise<boolean> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO scan_screens
        (id, scan_id, url, canonical_url, title, screen_type, adapter, signature, screenshot_key, full_page_key, target_count, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (scan_id, signature) DO NOTHING
       RETURNING id`,
      [
        screen.id,
        screen.scanId,
        screen.url,
        screen.canonicalUrl,
        screen.title,
        screen.screenType,
        screen.adapter,
        screen.signature,
        screen.screenshotKey || null,
        screen.fullPageKey || null,
        screen.targets.length,
        JSON.stringify(screen.metadata),
      ],
    );
    if (inserted.rowCount) {
      for (const target of screen.targets) await insertTarget(client, screen.scanId, screen.id, target);
    }
    await client.query("COMMIT");
    return Boolean(inserted.rowCount);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function insertTarget(client: PoolClient, scanId: string, screenId: string, target: TargetElement) {
  await client.query(
    `INSERT INTO scan_targets
      (id, scan_id, screen_id, role, label, locator, href, classification, skip_reason, box)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT DO NOTHING`,
    [
      target.id,
      scanId,
      screenId,
      target.role,
      target.label,
      target.locator,
      target.href || null,
      target.classification,
      target.skipReason || null,
      JSON.stringify(target.box),
    ],
  );
}

export interface LinkRecordInput {
  scanId: string;
  sourceUrl: string;
  targetUrl: string;
  normalizedUrl: string;
  scope: "admin" | "public" | "external" | "protocol";
  classification: string;
  statusCode?: number;
  ok?: boolean;
  redirectChain?: string[];
  skipReason?: string;
  error?: string;
}

export async function recordLink(link: LinkRecordInput): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO scan_links
      (scan_id, source_url, target_url, normalized_url, scope, classification, status_code, ok, redirect_chain, skip_reason, error)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (scan_id, source_url, normalized_url) DO UPDATE SET
       status_code = COALESCE(EXCLUDED.status_code, scan_links.status_code),
       ok = COALESCE(EXCLUDED.ok, scan_links.ok),
       redirect_chain = EXCLUDED.redirect_chain,
       skip_reason = COALESCE(EXCLUDED.skip_reason, scan_links.skip_reason),
       error = COALESCE(EXCLUDED.error, scan_links.error)`,
    [
      link.scanId,
      link.sourceUrl,
      link.targetUrl,
      link.normalizedUrl,
      link.scope,
      link.classification,
      link.statusCode ?? null,
      link.ok ?? null,
      JSON.stringify(link.redirectChain || []),
      link.skipReason || null,
      link.error || null,
    ],
  );
}

export async function updateLinksByTarget(
  scanId: string,
  normalizedUrl: string,
  result: { statusCode?: number; ok: boolean; redirectChain?: string[]; error?: string },
): Promise<void> {
  await getPool().query(
    `UPDATE scan_links SET status_code = $3, ok = $4, redirect_chain = $5, error = $6
     WHERE scan_id = $1 AND normalized_url = $2`,
    [
      scanId,
      normalizedUrl,
      result.statusCode ?? null,
      result.ok,
      JSON.stringify(result.redirectChain || []),
      result.error || null,
    ],
  );
}

export async function markUnresolvedLinks(scanId: string, reason: string): Promise<void> {
  await getPool().query(
    `UPDATE scan_links SET skip_reason = $2
     WHERE scan_id = $1 AND ok IS NULL AND skip_reason IS NULL`,
    [scanId, reason],
  );
}

export async function recordInventory(input: {
  scanId: string;
  resourceType: string;
  resourceId: string;
  title: string;
  editUrl?: string;
  publicUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<boolean> {
  const result = await getPool().query(
    `INSERT INTO scan_inventory
      (scan_id, resource_type, resource_id, title, edit_url, public_url, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (scan_id, resource_type, resource_id) DO NOTHING`,
    [
      input.scanId,
      input.resourceType,
      input.resourceId,
      input.title,
      input.editUrl || null,
      input.publicUrl || null,
      JSON.stringify(input.metadata || {}),
    ],
  );
  return Boolean(result.rowCount);
}

export async function recordFinding(input: {
  scanId: string;
  severity: "info" | "warning" | "error";
  kind: string;
  url?: string;
  message: string;
  metadata?: Record<string, unknown>;
}) {
  await getPool().query(
    `INSERT INTO scan_findings (scan_id, severity, kind, url, message, metadata)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [input.scanId, input.severity, input.kind, input.url || null, input.message, JSON.stringify(input.metadata || {})],
  );
}

export async function getScanSnapshot(scanId: string): Promise<ScanSnapshot | undefined> {
  await ensureSchema();
  const [scanResult, screensResult, summaryResult, linksResult] = await Promise.all([
    getPool().query("SELECT * FROM scans WHERE id = $1", [scanId]),
    getPool().query("SELECT * FROM scan_screens WHERE scan_id = $1 ORDER BY created_at ASC LIMIT 100", [scanId]),
    getPool().query(
      `SELECT count(*)::int AS total,
        count(*) FILTER (WHERE ok = true)::int AS passed,
        count(*) FILTER (WHERE ok = false)::int AS failed,
        count(*) FILTER (WHERE skip_reason IS NOT NULL)::int AS skipped
       FROM scan_links WHERE scan_id = $1`,
      [scanId],
    ),
    getPool().query("SELECT * FROM scan_links WHERE scan_id = $1 ORDER BY id DESC LIMIT 50", [scanId]),
  ]);
  const row = scanResult.rows[0];
  if (!row) return undefined;

  const screens: DiscoveredScreen[] = screensResult.rows.map((screen) => ({
    id: screen.id,
    url: screen.url,
    title: screen.title,
    screenType: screen.screen_type,
    adapter: screen.adapter,
    representative: screen.representative,
    targetCount: screen.target_count,
    metadata: { ...screen.metadata, screenshotKey: screen.screenshot_key, fullPageKey: screen.full_page_key },
  }));
  const recentLinks: LinkCheck[] = linksResult.rows.map((link) => ({
    id: String(link.id),
    sourceUrl: link.source_url,
    targetUrl: link.target_url,
    scope: link.scope,
    classification: link.classification,
    statusCode: link.status_code ?? undefined,
    ok: link.ok ?? undefined,
    skipReason: link.skip_reason ?? undefined,
    error: link.error ?? undefined,
  }));
  const summary = summaryResult.rows[0];

  return {
    id: row.id,
    siteUrl: row.site_url,
    title: row.title || undefined,
    prompt: row.prompt || undefined,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    limits: row.limits,
    detectedComponents: row.detected_components,
    coverage: row.coverage,
    error: row.error_code ? { code: row.error_code, message: row.error_message } : undefined,
    cancelRequested: row.cancel_requested,
    createdAt: row.created_at.toISOString(),
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    plan: row.automation_plan && Object.keys(row.automation_plan).length > 0 ? row.automation_plan : undefined,
    understanding: row.system_understanding && Object.keys(row.system_understanding).length > 0 ? row.system_understanding : undefined,
    guidebook: row.generated_guidebook && Object.keys(row.generated_guidebook).length > 0 ? row.generated_guidebook : undefined,
    screens,
    linkSummary: summary,
    recentLinks,
  };
}

export async function getFullScanManifest(scanId: string) {
  const snapshot = await getScanSnapshot(scanId);
  if (!snapshot) return undefined;
  const [targets, links, inventory, findings] = await Promise.all([
    getPool().query(
      `SELECT id, screen_id, role, label, locator, href, classification, skip_reason, box
       FROM scan_targets WHERE scan_id = $1 ORDER BY screen_id, id`,
      [scanId],
    ),
    getPool().query(
      `SELECT id, source_url, target_url, normalized_url, scope, classification, status_code, ok,
        redirect_chain, skip_reason, error
       FROM scan_links WHERE scan_id = $1 ORDER BY id`,
      [scanId],
    ),
    getPool().query(
      `SELECT resource_type, resource_id, title, edit_url, public_url, metadata
       FROM scan_inventory WHERE scan_id = $1 ORDER BY resource_type, resource_id`,
      [scanId],
    ),
    getPool().query(
      `SELECT severity, kind, url, message, metadata, created_at
       FROM scan_findings WHERE scan_id = $1 ORDER BY id`,
      [scanId],
    ),
  ]);

  return {
    manifestVersion: "1.0",
    generatedAt: new Date().toISOString(),
    scan: snapshot,
    targets: targets.rows.map((row) => ({
      id: row.id,
      screenId: row.screen_id,
      role: row.role,
      label: row.label,
      locator: row.locator,
      href: row.href || undefined,
      classification: row.classification,
      skipReason: row.skip_reason || undefined,
      box: row.box,
      coordinateSpace: "document",
    })),
    links: links.rows.map((row) => ({
      id: String(row.id),
      sourceUrl: row.source_url,
      targetUrl: row.target_url,
      normalizedUrl: row.normalized_url,
      scope: row.scope,
      classification: row.classification,
      statusCode: row.status_code ?? undefined,
      ok: row.ok ?? undefined,
      redirectChain: row.redirect_chain,
      skipReason: row.skip_reason || undefined,
      error: row.error || undefined,
    })),
    inventory: inventory.rows.map((row) => ({
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      title: row.title,
      editUrl: row.edit_url || undefined,
      publicUrl: row.public_url || undefined,
      metadata: row.metadata,
    })),
    findings: findings.rows.map((row) => ({
      severity: row.severity,
      kind: row.kind,
      url: row.url || undefined,
      message: row.message,
      metadata: row.metadata,
      createdAt: row.created_at.toISOString(),
    })),
  };
}

export async function closeDatabase(): Promise<void> {
  if (pool) await pool.end();
  pool = undefined;
  schemaPromise = undefined;
}

export async function expiredScanArtifacts(): Promise<Array<{ scanId: string; keys: string[] }>> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT s.id, s.secret_ref,
      COALESCE(jsonb_agg(jsonb_build_object('screenshot', ss.screenshot_key, 'fullPage', ss.full_page_key))
        FILTER (WHERE ss.id IS NOT NULL), '[]'::jsonb) AS screens
     FROM scans s
     LEFT JOIN scan_screens ss ON ss.scan_id = s.id
     WHERE s.expires_at <= now()
     GROUP BY s.id, s.secret_ref
     LIMIT 100`,
  );
  return result.rows.map((row) => {
    const keys = new Set<string>([row.secret_ref]);
    for (const screen of row.screens as Array<{ screenshot?: string; fullPage?: string }>) {
      if (screen.screenshot) keys.add(screen.screenshot);
      if (screen.fullPage) keys.add(screen.fullPage);
    }
    return { scanId: row.id, keys: [...keys].filter(Boolean) };
  });
}

export async function deleteExpiredScan(scanId: string): Promise<void> {
  await getPool().query("DELETE FROM scans WHERE id = $1 AND expires_at <= now()", [scanId]);
}

export async function findLatestCompletedScan(siteOrigin: string): Promise<string | undefined> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT id FROM scans WHERE site_origin = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1",
    [siteOrigin],
  );
  return result.rows[0]?.id;
}

export async function cloneScanScreens(fromScanId: string, toScanId: string): Promise<number> {
  await ensureSchema();
  const result = await getPool().query(
    `INSERT INTO scan_screens (id, scan_id, url, canonical_url, title, screen_type, adapter, signature, screenshot_key, full_page_key, target_count, metadata)
     SELECT gen_random_uuid(), $2, url, canonical_url, title, screen_type, adapter, signature, screenshot_key, full_page_key, target_count, metadata
     FROM scan_screens
     WHERE scan_id = $1
     ON CONFLICT (scan_id, signature) DO NOTHING
     RETURNING id`,
    [fromScanId, toScanId],
  );
  return result.rowCount || 0;
}

/**
 * True when a screenshot key is stored for a scan (as viewport or full-page
 * shot). Used by the same-origin screens route to authorize reads, including
 * keys cloned from an earlier scan via cloneScanScreens.
 */
export async function scanOwnsScreenKey(scanId: string, key: string): Promise<boolean> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT 1 FROM scan_screens
      WHERE scan_id = $1 AND (screenshot_key = $2 OR full_page_key = $2)
      LIMIT 1`,
    [scanId, key],
  );
  return (result.rowCount || 0) > 0;
}

/** Screens already stored for a scan (used by section retry to skip work). */
export async function listScanScreens(scanId: string): Promise<
  Array<{
    title: string;
    url: string;
    screenType: string;
    adapter: string;
    screenshotKey?: string;
    fullPageKey?: string;
    metadata: Record<string, unknown>;
  }>
> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT title, url, screen_type, adapter, screenshot_key, full_page_key, metadata
     FROM scan_screens WHERE scan_id = $1 ORDER BY created_at ASC LIMIT 200`,
    [scanId],
  );
  return result.rows.map((r) => ({
    title: r.title,
    url: r.url,
    screenType: r.screen_type,
    adapter: r.adapter,
    screenshotKey: r.screenshot_key || undefined,
    fullPageKey: r.full_page_key || undefined,
    metadata: (r.metadata || {}) as Record<string, unknown>,
  }));
}

/**
 * Delete stored screens for one step title (targets cascade). Used by
 * single-step recapture so the fresh screenshot replaces, not duplicates.
 */
export async function deleteScanScreensByTitle(scanId: string, title: string): Promise<number> {
  await ensureSchema();
  const result = await getPool().query("DELETE FROM scan_screens WHERE scan_id = $1 AND title = $2", [scanId, title]);
  return result.rowCount || 0;
}

export interface DashboardUser {
  id: string;
  username: string;
}

export interface UserScanSummary {
  id: string;
  siteUrl: string;
  title?: string;
  status: ScanStatus;
  stage: ScanStage;
  createdAt: string;
  completedAt?: string;
  screensCount: number;
}

export async function countUsers(): Promise<number> {
  await ensureSchema();
  const result = await getPool().query("SELECT COUNT(*)::int AS count FROM users");
  return result.rows[0]?.count || 0;
}

export async function createUser(
  username: string,
  passwordHash: string,
  recoveryCodeHash?: string,
): Promise<DashboardUser> {
  await ensureSchema();
  const result = await getPool().query(
    "INSERT INTO users (username, password_hash, recovery_code_hash) VALUES ($1, $2, $3) RETURNING id, username",
    [username.trim().toLowerCase(), passwordHash, recoveryCodeHash || null],
  );
  return result.rows[0];
}

export async function createInitialUser(
  username: string,
  passwordHash: string,
  recoveryCodeHash?: string,
): Promise<DashboardUser> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    // Serialize bootstrap attempts across processes so two simultaneous
    // requests cannot both create an owner account.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('guidebook-initial-user'))");
    const count = await client.query("SELECT COUNT(*)::int AS count FROM users");
    if ((count.rows[0]?.count || 0) > 0) {
      throw new Error("registration_closed");
    }
    const result = await client.query(
      "INSERT INTO users (username, password_hash, recovery_code_hash) VALUES ($1, $2, $3) RETURNING id, username",
      [username.trim().toLowerCase(), passwordHash, recoveryCodeHash || null],
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function getUserByUsername(username: string): Promise<{ id: string; username: string; passwordHash: string } | undefined> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT id, username, password_hash AS "passwordHash" FROM users WHERE LOWER(username) = LOWER($1)`,
    [username.trim()],
  );
  return result.rows[0];
}

export async function createSession(tokenHash: string, userId: string, ttlSeconds = 30 * 24 * 60 * 60): Promise<void> {
  await ensureSchema();
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  await getPool().query(
    `INSERT INTO user_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (token_hash) DO UPDATE SET expires_at = $3`,
    [tokenHash, userId, expiresAt],
  );
}

export async function getSessionUser(tokenHash: string): Promise<DashboardUser | undefined> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT u.id, u.username
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );
  return result.rows[0];
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM user_sessions WHERE token_hash = $1", [tokenHash]);
}

export async function getUserForReset(
  username: string,
): Promise<{ id: string; username: string; recoveryCodeHash?: string } | undefined> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT id, username, recovery_code_hash AS "recoveryCodeHash"
     FROM users WHERE LOWER(username) = LOWER($1)`,
    [username.trim()],
  );
  return result.rows[0];
}

export async function setRecoveryCode(userId: string, recoveryCodeHash: string): Promise<void> {
  await ensureSchema();
  await getPool().query("UPDATE users SET recovery_code_hash = $2 WHERE id = $1", [userId, recoveryCodeHash]);
}

/**
 * Replaces a password and revokes sessions in one transaction.
 *
 * Pass `keepSessionTokenHash` to keep the caller signed in on the current
 * device while signing out every other session.
 */
export async function updatePassword(
  userId: string,
  passwordHash: string,
  options: { recoveryCodeHash?: string; keepSessionTokenHash?: string } = {},
): Promise<void> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE users
       SET password_hash = $2,
           password_changed_at = now(),
           recovery_code_hash = COALESCE($3, recovery_code_hash)
       WHERE id = $1`,
      [userId, passwordHash, options.recoveryCodeHash ?? null],
    );
    if (options.keepSessionTokenHash) {
      await client.query(
        "DELETE FROM user_sessions WHERE user_id = $1 AND token_hash <> $2",
        [userId, options.keepSessionTokenHash],
      );
    } else {
      await client.query("DELETE FROM user_sessions WHERE user_id = $1", [userId]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function getScanOwnerId(scanId: string): Promise<string | undefined> {
  await ensureSchema();
  const result = await getPool().query("SELECT user_id FROM scans WHERE id = $1", [scanId]);
  return result.rows[0]?.user_id || undefined;
}

export async function getUserScans(userId?: string): Promise<UserScanSummary[]> {
  await ensureSchema();
  const query = userId
    ? `SELECT s.id, s.site_url, s.title, s.status, s.stage, s.created_at, s.completed_at,
              COALESCE(COUNT(ss.id), 0)::int AS screens_count
       FROM scans s
       LEFT JOIN scan_screens ss ON ss.scan_id = s.id
       WHERE s.user_id = $1
       GROUP BY s.id, s.site_url, s.title, s.status, s.stage, s.created_at, s.completed_at
       ORDER BY s.created_at DESC LIMIT 50`
    : `SELECT s.id, s.site_url, s.title, s.status, s.stage, s.created_at, s.completed_at,
              COALESCE(COUNT(ss.id), 0)::int AS screens_count
       FROM scans s
       LEFT JOIN scan_screens ss ON ss.scan_id = s.id
       GROUP BY s.id, s.site_url, s.title, s.status, s.stage, s.created_at, s.completed_at
       ORDER BY s.created_at DESC LIMIT 50`;
  const params = userId ? [userId] : [];
  const result = await getPool().query(query, params);
  return result.rows.map((row) => ({
    id: row.id,
    siteUrl: row.site_url,
    title: row.title || undefined,
    status: row.status,
    stage: row.stage,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : "",
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : undefined,
    screensCount: Number(row.screens_count) || 0,
  }));
}

