import { spawn } from "node:child_process";
import { resolve } from "node:path";

const programs = [
  {
    name: "web",
    args: [resolve("node_modules/next/dist/bin/next"), "start"],
    maxOldSpaceSizeMb: 128,
  },
  {
    name: "worker",
    args: ["--import", "tsx", resolve("worker/index.ts")],
    maxOldSpaceSizeMb: 160,
  },
];

const children = new Map();
let shuttingDown = false;
let requestedExitCode = 0;
let forceStopTimer;

function nodeOptions(maxOldSpaceSizeMb) {
  const inherited = process.env.NODE_OPTIONS?.trim();
  return [inherited, `--max-old-space-size=${maxOldSpaceSizeMb}`].filter(Boolean).join(" ");
}

function maybeExit() {
  if (children.size !== 0) return;
  if (forceStopTimer) clearTimeout(forceStopTimer);
  process.exit(requestedExitCode);
}

function stopAll(exitCode, reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  requestedExitCode = exitCode;
  process.stdout.write(`Stopping free Render processes (${reason}).\n`);

  for (const child of children.values()) child.kill("SIGTERM");
  forceStopTimer = setTimeout(() => {
    for (const child of children.values()) child.kill("SIGKILL");
  }, 10_000);
  forceStopTimer.unref();
  maybeExit();
}

for (const program of programs) {
  const child = spawn(process.execPath, program.args, {
    env: {
      ...process.env,
      NODE_OPTIONS: nodeOptions(program.maxOldSpaceSizeMb),
    },
    stdio: "inherit",
  });

  children.set(program.name, child);
  child.once("error", (error) => {
    process.stderr.write(`${program.name} failed to start: ${error.message}\n`);
    stopAll(1, `${program.name} start failure`);
  });
  child.once("exit", (code, signal) => {
    children.delete(program.name);
    process.stdout.write(`${program.name} exited (${signal || code || 0}).\n`);
    if (!shuttingDown) stopAll(code && code !== 0 ? code : 1, `${program.name} exited`);
    maybeExit();
  });
}

process.on("SIGTERM", () => stopAll(0, "SIGTERM"));
process.on("SIGINT", () => stopAll(0, "SIGINT"));
