import http from "node:http";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  browserHeadless,
  SCAN_QUEUE_NAME,
  workerConcurrency,
} from "./config";
import {
  countUsers,
  getScanOwnerId,
  getSessionUser,
  getSystemTelemetrySummary,
  getUserScans,
  listAuditEvents,
  listUsers,
  type AuditEvent,
  type DashboardUser,
  type ManagedDashboardUser,
  type SystemTelemetrySummary,
  type UserScanSummary,
} from "./db";
import { hashAccessToken } from "./crypto";
import { getScanQueue } from "./queue";
import { hasCapability, type Capability } from "./rbac";
import { SESSION_COOKIE } from "./session";
import {
  getHydratedScanSnapshot,
  isTerminalScanStatus,
  isValidUuid,
} from "./snapshot";
import type { ScanSnapshot } from "./types";

export const getCurrentUser = cache(async (): Promise<DashboardUser | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    return (await getSessionUser(hashAccessToken(token))) ?? null;
  } catch {
    return null;
  }
});

export const getAuthOverview = cache(async (): Promise<{ user: DashboardUser | null; needsSetup: boolean }> => {
  const [user, totalUsers] = await Promise.all([
    getCurrentUser(),
    countUsers().catch(() => 0),
  ]);
  return { user, needsSetup: totalUsers === 0 };
});

export async function requireAuthenticatedUser(currentPath?: string): Promise<DashboardUser> {
  const { user, needsSetup } = await getAuthOverview();
  if (!user) {
    if (needsSetup) redirect("/setup");
    redirect(currentPath ? `/login?next=${encodeURIComponent(currentPath)}` : "/login");
  }
  return user;
}

export const getWorkspaceScans = cache(async (user: DashboardUser): Promise<UserScanSummary[]> => {
  const canReadAll = hasCapability(user, "scan.read.all");
  return getUserScans(canReadAll ? undefined : user.id);
});

export const getWorkspaceUsers = cache(async (user: DashboardUser): Promise<ManagedDashboardUser[] | null> => {
  if (!hasCapability(user, "users.read")) return null;
  const all = await listUsers();
  return user.role === "developer" ? all : all.filter((u) => u.role !== "developer");
});

export const getWorkspaceAuditEvents = cache(async (user: DashboardUser, limit = 100): Promise<AuditEvent[] | null> => {
  if (!hasCapability(user, "audit.read")) return null;
  return listAuditEvents(limit);
});

export async function requireCapability(
  capability: Capability,
  currentPath?: string,
): Promise<{ user: DashboardUser; allowed: boolean }> {
  const user = await requireAuthenticatedUser(currentPath);
  return { user, allowed: hasCapability(user, capability) };
}

export type ScanAccessResult =
  | { status: "ok"; user: DashboardUser; snapshot: ScanSnapshot }
  | { status: "forbidden"; user: DashboardUser };

export const loadAuthorizedScan = cache(
  async (scanId: string, currentPath?: string): Promise<ScanAccessResult> => {
    const user = await requireAuthenticatedUser(currentPath);
    if (!isValidUuid(scanId)) {
      notFound();
    }

    const [snapshot, ownerId] = await Promise.all([
      getHydratedScanSnapshot(scanId),
      getScanOwnerId(scanId),
    ]);

    if (!snapshot) {
      notFound();
    }

    const canAccess = hasCapability(user, "scan.read.all") || ownerId === user.id;
    if (!canAccess) {
      return { status: "forbidden", user };
    }

    return { status: "ok", user, snapshot };
  },
);

export interface DeveloperSystemSnapshot {
  telemetry: SystemTelemetrySummary;
  worker: {
    available: boolean;
    running: boolean;
    status: string;
    startedAt?: string;
    container: string;
    detail?: string;
  };
  queue: {
    connected: boolean;
    name: string;
    active: number;
    waiting: number;
    delayed: number;
    failed: number;
    completed: number;
  };
  storage: {
    bucket: string;
    endpoint: string;
    publicEndpoint: string;
    encryption: string;
    credentialsVaultReady: boolean;
  };
  runtimeConfig: {
    sectionScope: string;
    fullGuide: boolean;
    extraElementorTasks: boolean;
    browserMode: "Headless Chromium" | "Headed Chromium";
    workerConcurrency: number;
    nodeEnv: string;
  };
  recentAuditEvents: AuditEvent[];
}

function inspectWorkerContainer(containerName: string): Promise<DeveloperSystemSnapshot["worker"]> {
  if (process.env.WORKER_CONTROL_ENABLED !== "true") {
    return Promise.resolve({
      available: false,
      running: false,
      status: "disabled",
      container: containerName,
      detail: "Docker socket control is disabled",
    });
  }
  return new Promise((resolve) => {
    const req = http.request(
      {
        socketPath: "/var/run/docker.sock",
        path: `/containers/${encodeURIComponent(containerName)}/json`,
        method: "GET",
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: unknown) => {
          body += String(chunk);
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            resolve({
              available: false,
              running: false,
              status: res.statusCode === 404 ? "missing" : "unreachable",
              container: containerName,
              detail: res.statusCode === 404 ? "Container not found" : `Docker status ${res.statusCode}`,
            });
            return;
          }
          try {
            const parsed = JSON.parse(body) as {
              State?: { Running?: boolean; Status?: string; StartedAt?: string };
            };
            const state = parsed.State || {};
            resolve({
              available: true,
              running: Boolean(state.Running),
              status: state.Status || "unknown",
              startedAt: state.StartedAt,
              container: containerName,
            });
          } catch {
            resolve({
              available: false,
              running: false,
              status: "unreachable",
              container: containerName,
              detail: "Invalid Docker response",
            });
          }
        });
      },
    );
    req.on("error", () => {
      resolve({
        available: false,
        running: false,
        status: "socket_unavailable",
        container: containerName,
        detail: "Docker socket unavailable on host",
      });
    });
    req.setTimeout(2_500, () => {
      req.destroy();
      resolve({
        available: false,
        running: false,
        status: "timeout",
        container: containerName,
        detail: "Docker socket timed out",
      });
    });
    req.end();
  });
}

async function inspectQueueCounts(): Promise<DeveloperSystemSnapshot["queue"]> {
  try {
    const counts = await Promise.race([
      getScanQueue().getJobCounts("active", "waiting", "delayed", "failed", "completed"),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_000)),
    ]);
    if (!counts) {
      return {
        connected: false,
        name: SCAN_QUEUE_NAME,
        active: 0,
        waiting: 0,
        delayed: 0,
        failed: 0,
        completed: 0,
      };
    }
    return {
      connected: true,
      name: SCAN_QUEUE_NAME,
      active: Number(counts.active) || 0,
      waiting: Number(counts.waiting) || 0,
      delayed: Number(counts.delayed) || 0,
      failed: Number(counts.failed) || 0,
      completed: Number(counts.completed) || 0,
    };
  } catch {
    return {
      connected: false,
      name: SCAN_QUEUE_NAME,
      active: 0,
      waiting: 0,
      delayed: 0,
      failed: 0,
      completed: 0,
    };
  }
}

export interface AdminOperationsSnapshot {
  totalScans: number;
  statusCounts: Record<string, number>;
  totalScreens: number;
  usersByRole: { admin: number; web_designer: number };
  activeSessions: number;
  recentAuditEvents: AuditEvent[];
}

export const getAdminOperationsSnapshot = cache(async (): Promise<AdminOperationsSnapshot> => {
  const [telemetry, recentAuditEvents] = await Promise.all([
    getSystemTelemetrySummary(),
    listAuditEvents(8).catch(() => [] as AuditEvent[]),
  ]);
  return {
    totalScans: telemetry.totalScans,
    statusCounts: telemetry.statusCounts,
    totalScreens: telemetry.totalScreens,
    usersByRole: {
      admin: telemetry.usersByRole.admin,
      web_designer: telemetry.usersByRole.web_designer,
    },
    activeSessions: telemetry.activeSessions,
    recentAuditEvents,
  };
});

export const getDeveloperSystemSnapshot = cache(async (): Promise<DeveloperSystemSnapshot> => {
  const containerName = process.env.WORKER_CONTAINER_NAME || "guidebook-gen-worker-1";
  const [telemetry, worker, queue, recentAuditEvents] = await Promise.all([
    getSystemTelemetrySummary(),
    inspectWorkerContainer(containerName),
    inspectQueueCounts(),
    listAuditEvents(8).catch(() => [] as AuditEvent[]),
  ]);

  return {
    telemetry,
    worker,
    queue,
    storage: {
      bucket: process.env.S3_BUCKET || "guidebook-evidence",
      endpoint: process.env.S3_ENDPOINT || "http://minio:9000",
      publicEndpoint: process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT || "Same-origin proxy",
      encryption: process.env.S3_DISABLE_SERVER_ENCRYPTION === "true" ? "App-level AES-256-GCM" : "S3 SSE-AES256 + AES-256-GCM",
      credentialsVaultReady: Boolean(process.env.SCAN_ENCRYPTION_KEY),
    },
    runtimeConfig: {
      sectionScope: process.env.GUIDEBOOK_SECTION_SCOPE || "guide",
      fullGuide: process.env.GUIDEBOOK_FULL_GUIDE === "1" || process.env.GUIDEBOOK_FULL_GUIDE === "true",
      extraElementorTasks: process.env.ELEMENTOR_TASKS_EXTRA === "1" || process.env.ELEMENTOR_TASKS_EXTRA === "true",
      browserMode: browserHeadless() ? "Headless Chromium" : "Headed Chromium",
      workerConcurrency: workerConcurrency(),
      nodeEnv: process.env.NODE_ENV || "development",
    },
    recentAuditEvents,
  };
});

/**
 * Resolves convenience top-level scan shortcuts (e.g. /screenshots -> /scans/[scanId]/screenshots).
 * Prefers the newest completed/terminal scan for report tabs, falling back to the newest scan.
 */
export async function resolveShortcutTarget(
  tabSegment: "guidebook" | "screenshots" | "plan" | "understanding" | "safety-log" | "missing-figures",
): Promise<never> {
  const user = await requireAuthenticatedUser(`/${tabSegment}`);
  const scans = await getWorkspaceScans(user);
  if (scans.length === 0) {
    redirect("/scan");
  }
  const preferred = scans.find((scan) => isTerminalScanStatus(scan.status)) ?? scans[0];
  if (!isTerminalScanStatus(preferred.status)) {
    redirect(`/scans/${preferred.id}/monitor`);
  }
  redirect(`/scans/${preferred.id}/${tabSegment}`);
}
