#!/usr/bin/env node
/**
 * One-command live watch: `npm run watch`.
 * Stops the staging worker, opens supervised SSH tunnels, runs the worker
 * headed on your screen, then restores everything on exit.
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stagingStopped = false;
let tunnelProc = null;
let restored = false;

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

function startTunnel() {
  const args = ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4"];
  for (const t of TUNNELS) args.push("-L", `${t.local}:${t.remote}`);
  args.push(SSH_HOST);
  tunnelProc = spawn("ssh", args, { stdio: "ignore" });
  tunnelProc.on("exit", (code) => {
    tunnelProc = null;
    if (!restored) console.error(`[watch] tunnel ssh exited (${code ?? "?"}).`);
  });
  tunnelProc.on("error", (e) => {
    tunnelProc = null;
    if (!restored) console.error(`[watch] tunnel ssh error: ${e.message}`);
  });
}

function killTunnels() {
  try { tunnelProc?.kill("SIGKILL"); } catch { /* ignore */ }
  tunnelProc = null;
  // Backup: catch orphans from killed runs (same ports, same target).
  if (process.platform !== "win32") {
    sh("pkill", ["-f", `ssh.*-L 54321:localhost:55432.*${SSH_HOST}`]);
  }
}

async function waitStagingListening() {
  for (let i = 0; i < 12; i++) {
    await sleep(5000);
    const logs = sshRemote("docker logs guidebook-gen-worker-1 --tail 5 2>&1");
    if (logs.out.includes("listening")) return true;
  }
  return false;
}

async function restoreStaging(reason) {
  if (restored) return;
  restored = true;
  console.log(`\n[watch] ${reason}; restoring staging worker and killing tunnels…`);
  killTunnels();
  if (!stagingStopped) {
    console.log("[watch] staging worker was never stopped; nothing to restore.");
    return;
  }
  sshRemote("cd ~/guidebook-gen && docker compose start worker >/dev/null 2>&1");
  if (await waitStagingListening()) console.log("[watch] staging worker listening again. Done.");
  else console.log(`[watch] WARNING: staging worker may not be listening. Check: ssh ${SSH_HOST} 'docker logs guidebook-gen-worker-1 --tail 5'`);
}

async function main() {
  let exitCode = 0;
  try {
    console.log("[watch] Preflight…");
    if (!existsSync(ENV_FILE)) {
      console.error(`[watch] Missing ${ENV_FILE}. One-time setup: see docs/watch-worker-live.md ("One-time setup" + ".env.headed").`);
      process.exitCode = 1;
      return;
    }
    if (process.platform !== "win32" && !process.env.DISPLAY) {
      console.error("[watch] No DISPLAY — run this on your desktop machine, not over plain ssh.");
      process.exitCode = 1;
      return;
    }
    const isWindows = process.platform === "win32";
    let chromiumFound = false;
    if (isWindows) {
      const localAppData = process.env.LOCALAPPDATA || "";
      const pwDir = path.join(localAppData, "ms-playwright");
      chromiumFound = existsSync(pwDir);
    } else {
      const chromium = sh("bash", ["-c", "ls -d ~/.cache/ms-playwright/chromium-* 2>/dev/null | head -n 1"]);
      chromiumFound = Boolean(chromium.out);
    }
    if (!chromiumFound) {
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

        if (isWindows) {
      spawnSync("powershell", ["-Command", 'Get-Process -Name "chrome" -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*ms-playwright*" } | Stop-Process -Force']);
    }
    const env = { ...process.env, ...parseEnvFile(ENV_FILE), HEADED: "1", ELEMENTOR_TASKS_EXTRA: "1" };
    const required = ["DATABASE_URL", "REDIS_URL", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "SCAN_ENCRYPTION_KEY"];
    const missing = required.filter((k) => !env[k] || /FILL_ME/.test(env[k]));
    if (missing.length > 0) {
      console.error(`[watch] ${ENV_FILE} still has placeholders: ${missing.join(", ")}. Fill them from the staging .env (see docs/watch-worker-live.md).`);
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
    stagingStopped = true;

    console.log("[watch] Opening supervised tunnels…");
    startTunnel();
    for (const t of TUNNELS) {
      let ok = false;
      for (let i = 0; i < 15 && !ok; i++) {
        ok = await portOpen(t.local);
        if (!ok) await sleep(1000);
      }
      if (!ok) throw new Error(`tunnel for ${t.name} (:${t.local}) never came up`);
    }
    for (let i = 0; i < 10; i++) {
      if (await redisPing(63790)) break;
      if (i === 9) throw new Error("Redis PING through the tunnel failed");
      await sleep(1000);
    }
    // Soak test: a tunnel can pass one PING then die. Prove 10s of life.
    console.log("[watch] Soak-testing tunnel 10s…");
    await sleep(10000);
    if (!(await redisPing(63790))) throw new Error("Tunnel died during soak test");
    console.log("[watch] Tunnels verified (Redis PONG, soaked).");

    console.log("[watch] Starting local headed worker. Trigger the scan from the dashboard, then hands off.");
    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(npmCmd, ["run", "worker", "--silent"], { cwd: ROOT, env, stdio: "inherit", shell: process.platform === "win32" });
    let workerCode = null;
    child.on("exit", (c) => { workerCode = c ?? 0; });
    process.on("SIGINT", () => { child.kill("SIGINT"); });
    process.on("SIGTERM", () => { child.kill("SIGTERM"); });

    // Supervisor: re-PONG every 15s; restart the tunnel on failure, abort
    // the run after 3 consecutive dead cycles (~45s of dead air).
    let failures = 0;
    const sup = setInterval(async () => {
      if (workerCode !== null) return;
      if (await redisPing(63790)) { failures = 0; return; }
      failures++;
      if (failures >= 3) {
        console.error("[watch] tunnel unrecoverable; stopping local worker.");
        child.kill("SIGTERM");
        return;
      }
      console.error(`[watch] tunnel PONG failed (${failures}); restarting tunnel…`);
      killTunnels();
      await sleep(1000);
      startTunnel();
    }, 15000);

    await new Promise((resolve) => child.on("exit", () => resolve()));
    clearInterval(sup);
    exitCode = workerCode ?? 0;
  } catch (e) {
    console.error(`[watch] aborted: ${e instanceof Error ? e.message : e}`);
    exitCode = 1;
  } finally {
    await restoreStaging(exitCode === 0 ? "local worker exited" : "aborted");
    process.exitCode = exitCode;
  }
}

await main();
