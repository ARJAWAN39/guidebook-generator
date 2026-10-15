#!/usr/bin/env node
/**
 * One-command live watch: `npm run watch`.
 * Stops the staging worker, tunnels staging services locally, runs the
 * worker headed on your screen, then restores everything on exit.
 * Selenium-simple: trigger the scan from the dashboard AFTER this prints
 * "listening", hands off mouse/keyboard, watch.
 *
 * One-time setup: create .env.headed (see docs/watch-worker-live.md).
 * It is git-ignored (.env*); never commit it.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SSH_HOST = process.env.GUIDEBOOK_STAGING_SSH || "guidebook-staging";
const ENV_FILE = path.join(ROOT, ".env.headed");
const TUNNELS = [
  // Remote ends are VPS-localhost ports: tunnel hostnames resolve on the VPS
  // host itself, NOT inside Docker networks, so service names would RST.
  { local: 54321, remote: "localhost:55432", name: "postgres" },
  { local: 63790, remote: "localhost:56379", name: "redis" },
  { local: 9000, remote: "localhost:9002", name: "minio" },
];

let cleaned = false;

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 30000, ...opts });
  return { code: r.status ?? 1, out: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}

function sshRemote(command) {
  return sh("ssh", ["-o", "ConnectTimeout=10", SSH_HOST, command]);
}

function parseEnvFile(p) {
  const env = {};
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[t.slice(0, i).trim()] = v;
  }
  return env;
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port }, () => { s.destroy(); resolve(true); });
    s.on("error", () => resolve(false));
    s.setTimeout(2000, () => { s.destroy(); resolve(false); });
  });
}

// TCP-accept proves nothing about the forwarded path (that failure mode bit
// us: accept OK, first byte RST). Speak real Redis protocol instead.
function redisPing(port) {
  return new Promise((resolve) => {
    let done = false;
    const ok = (v) => { if (!done) { done = true; s.destroy(); resolve(v); } };
    const s = net.connect({ host: "127.0.0.1", port });
    s.on("connect", () => s.write("PING\r\n"));
    s.on("data", (d) => ok(d.toString().startsWith("+PONG")));
    s.on("error", () => ok(false));
    s.setTimeout(5000, () => ok(false));
  });
}

async function waitPort(port, label) {
  for (let i = 0; i < 15; i++) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error(`Tunnel for ${label} (:${port}) never came up.`);
  return false;
}

function cleanup(reason) {
  if (cleaned) return;
  cleaned = true;
  console.log(`\n[watch] ${reason}; restoring staging worker and killing tunnels…`);
  // Kill our tunnel ssh (pkill our own -f pattern only).
  sh("pkill", ["-f", `ssh.*-L 54321:localhost:55432.*${SSH_HOST}`]);
  const start = sshRemote("cd ~/guidebook-gen && docker compose start worker 2>&1 | tail -n 2");
  console.log(`[watch] staging worker start: ${start.out.split("\n").pop()}`);
  const logs = sshRemote("sleep 20; docker logs guidebook-gen-worker-1 --tail 2 2>&1 | tail -n 2");
  if (logs.out.includes("listening")) console.log("[watch] staging worker listening again. Done.");
  else console.log(`[watch] WARNING: staging worker may not be listening. Check: ssh ${SSH_HOST} 'docker logs guidebook-gen-worker-1 --tail 5'`);
}

async function main() {
  console.log("[watch] Preflight…");
  if (!existsSync(ENV_FILE)) {
    console.error(`[watch] Missing ${ENV_FILE}. One-time setup: see docs/watch-worker-live.md ("One-time setup" + ".env.headed").`);
    process.exitCode = 1;
    return;
  }
  if (!process.env.DISPLAY) {
    console.error("[watch] No DISPLAY — run this on your desktop machine, not over plain ssh.");
    process.exitCode = 1;
    return;
  }
  const chromium = sh("bash", ["-c", "ls -d ~/.cache/ms-playwright/chromium-* 2>/dev/null | head -n 1"]);
  if (!chromium.out) {
    console.error("[watch] No local Chromium. Run: npx playwright install chromium");
    process.exitCode = 1;
    return;
  }
  const dirty = sh("git", ["status", "--short"], { cwd: ROOT });
  if (dirty.out) console.log("[watch] NOTE: uncommitted local changes — this run differs from staging code:\n" + dirty.out);

  // Refuse while a scan runs: two workers must never share the queue.
  const running = sshRemote(`docker exec guidebook-gen-postgres-1 psql -U guidebook -d guidebook -t -A -c "SELECT count(*) FROM scans WHERE status='running';"`);
  if (running.code !== 0) {
    console.error("[watch] Cannot reach staging. Aborting.");
    process.exitCode = 1;
    return;
  }
  if (running.out.trim() !== "0") {
    console.error("[watch] A scan is running on staging. Wait for it to finish, then retry.");
    process.exitCode = 1;
    return;
  }

  console.log("[watch] Stopping staging worker…");
  const stop = sshRemote("cd ~/guidebook-gen && docker compose stop worker 2>&1 | tail -n 1");
  if (stop.code !== 0) {
    console.error(`[watch] Could not stop staging worker: ${stop.out}`);
    process.exitCode = 1;
    return;
  }

  console.log("[watch] Opening tunnels…");
  const tunnelArgs = ["-f", "-N", "-o", "ExitOnForwardFailure=yes"];
  for (const t of TUNNELS) tunnelArgs.push("-L", `${t.local}:${t.remote}`);
  tunnelArgs.push(SSH_HOST);
  const tun = sh("ssh", tunnelArgs);
  if (tun.code !== 0) {
    console.error(`[watch] Tunnel failed: ${tun.out}`);
    sshRemote("cd ~/guidebook-gen && docker compose start worker >/dev/null 2>&1");
    process.exitCode = 1;
    return;
  }
  for (const t of TUNNELS) {
    if (!(await waitPort(t.local, t.name))) {
      cleanup("tunnel failure");
      process.exitCode = 1;
      return;
    }
  }
  // Protocol-level proof for Redis (staging redis has no password).
  for (let i = 0; i < 10; i++) {
    if (await redisPing(63790)) break;
    if (i === 9) {
      console.error("[watch] Redis PING through the tunnel failed — forwarded path is dead. Aborting.");
      cleanup("redis ping failure");
      process.exitCode = 1;
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log("[watch] Tunnels verified (Redis PONG).");

  const env = { ...process.env, ...parseEnvFile(ENV_FILE), HEADED: "1" };
  const required = ["DATABASE_URL", "REDIS_URL", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "SCAN_ENCRYPTION_KEY"];
  const missing = required.filter((k) => !env[k] || /FILL_ME/.test(env[k]));
  if (missing.length > 0) {
    console.error(`[watch] ${ENV_FILE} still has placeholders: ${missing.join(", ")}. Fill them from the staging .env (see docs/watch-worker-live.md).`);
    process.exitCode = 1;
    return;
  }
  console.log("[watch] Starting local headed worker. Trigger the scan from the dashboard, then hands off.");
  const child = spawn("npm", ["run", "worker", "--silent"], { cwd: ROOT, env, stdio: "inherit" });

  const code = await new Promise((resolve) => {
    const done = (c) => resolve(c ?? 0);
    child.on("exit", done);
    process.on("SIGINT", () => { child.kill("SIGINT"); });
    process.on("SIGTERM", () => { child.kill("SIGTERM"); });
  });
  cleanup(`local worker exited (${code})`);
  process.exitCode = code;
}

process.on("uncaughtException", (e) => {
  console.error(`[watch] crashed: ${e.message}`);
  cleanup("crash");
  process.exitCode = 1;
});

await main();
