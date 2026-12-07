import http from "node:http";
import { NextResponse } from "next/server";
import { countRunningScans, recordAuditEvent } from "@/lib/scans/db";
import { getRequestUser } from "@/lib/scans/session";
import { hasCapability } from "@/lib/scans/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKER_CONTAINER = process.env.WORKER_CONTAINER_NAME || "guidebook-gen-worker-1";

function workerControlEnabled(): boolean {
  return process.env.WORKER_CONTROL_ENABLED === "true";
}

function dockerRequest(path: string, method = "GET"): Promise<{ status: number; body: string }> {
  if (!workerControlEnabled()) {
    return Promise.reject(new Error("EACCES: Docker control disabled"));
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: "/var/run/docker.sock", path, method }, (res) => {
      let data = "";
      res.on("data", (chunk: unknown) => {
        data += String(chunk);
      });
      res.on("end", () => resolve({ status: res.statusCode || 0, body: data }));
    });
    req.on("error", reject);
    req.setTimeout(15_000, () => req.destroy(new Error("docker socket timeout")));
    req.end();
  });
}

async function workerState(): Promise<{ running: boolean; status: string; startedAt?: string }> {
  const { status, body } = await dockerRequest(`/containers/${encodeURIComponent(WORKER_CONTAINER)}/json`);
  if (status === 404) throw new Error("worker container not found");
  if (status !== 200) throw new Error(`docker reported status ${status}`);
  const state = (JSON.parse(body) as { State?: { Running?: boolean; Status?: string; StartedAt?: string } }).State || {};
  return { running: Boolean(state.Running), status: state.Status || "unknown", startedAt: state.StartedAt };
}

export async function GET(request: Request) {
  const user = await getRequestUser(request);
  if (!hasCapability(user, "worker.read")) return NextResponse.json({ error: "Developer access required" }, { status: 403 });
  try {
    return NextResponse.json({ ...(await workerState()), container: WORKER_CONTAINER });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Docker unavailable";
    const noSocket = /ENOENT|EACCES/.test(detail);
    return NextResponse.json(
      { error: noSocket ? "Docker control is not available on this host" : "Unable to read worker status" },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  const user = await getRequestUser(request);
  if (!user || !hasCapability(user, "worker.restart")) return NextResponse.json({ error: "Developer access required" }, { status: 403 });
  let force = false;
  try {
    const payload = (await request.json()) as { force?: boolean };
    force = payload?.force === true;
  } catch {
    force = false;
  }
  try {
    const running = await countRunningScans().catch(() => 0);
    if (running > 0 && !force) {
      return NextResponse.json(
        { error: `${running} scan(s) running. Restart anyway to interrupt them.`, running },
        { status: 409 },
      );
    }
    const { status } = await dockerRequest(
      `/containers/${encodeURIComponent(WORKER_CONTAINER)}/restart?t=10`,
      "POST",
    );
    if (status !== 204) {
      return NextResponse.json({ error: `Docker refused the restart (status ${status})` }, { status: 502 });
    }
    await recordAuditEvent({
      actor: user,
      action: force ? "worker.force_restarted" : "worker.restarted",
      targetType: "worker",
      targetId: WORKER_CONTAINER,
      metadata: { interruptedRunningScans: running },
    });
    return NextResponse.json({ ok: true, container: WORKER_CONTAINER, restartedAt: new Date().toISOString() });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Docker unavailable";
    const noSocket = /ENOENT|EACCES/.test(detail);
    return NextResponse.json(
      { error: noSocket ? "Docker control is not available on this host" : "Unable to restart worker" },
      { status: 503 },
    );
  }
}
