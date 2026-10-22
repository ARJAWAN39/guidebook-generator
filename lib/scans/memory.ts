import fs from "node:fs";
import os from "node:os";

/**
 * Memory snapshot for the scan profile.
 *
 * The renderer stalls when the host runs out of memory and starts swapping.
 * Recording memory next to every scan tells us whether a capture failure was
 * the environment rather than the page.
 */
export interface MemorySnapshot {
  /** Worker process RSS in MB. */
  rssMb: number;
  /** Worker heap used in MB. */
  heapMb: number;
  /** Host total RAM in MB. */
  hostTotalMb: number;
  /** Host memory still available in MB. */
  hostAvailableMb: number;
  /** Host swap size in MB. */
  swapTotalMb: number;
  /** Host swap still free in MB. */
  swapFreeMb: number;
  /** Swap used, in percent. */
  swapUsedPercent: number;
}

function readMemInfo(): Record<string, number> {
  const values: Record<string, number> = {};
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf-8");
    for (const line of raw.split("\n")) {
      const match = /^([A-Za-z_()]+):\s+(\d+)\s*kB/.exec(line.trim());
      if (match) values[match[1]] = Number(match[2]) / 1024;
    }
  } catch {
    // Not Linux, or /proc is not mounted: fall back to os values.
  }
  return values;
}

/** Current memory pressure, in megabytes. */
export function memorySnapshot(): MemorySnapshot {
  const usage = process.memoryUsage();
  const info = readMemInfo();
  const swapTotalMb = info.SwapTotal ?? 0;
  const swapFreeMb = info.SwapFree ?? 0;
  const swapUsedPercent = swapTotalMb > 0 ? Math.round(((swapTotalMb - swapFreeMb) / swapTotalMb) * 100) : 0;
  return {
    rssMb: Math.round(usage.rss / 1024 / 1024),
    heapMb: Math.round(usage.heapUsed / 1024 / 1024),
    hostTotalMb: Math.round(info.MemTotal ?? os.totalmem() / 1024 / 1024),
    hostAvailableMb: Math.round(info.MemAvailable ?? os.freemem() / 1024 / 1024),
    swapTotalMb: Math.round(swapTotalMb),
    swapFreeMb: Math.round(swapFreeMb),
    swapUsedPercent,
  };
}

/** One-line summary for the scan profile finding. */
export function memorySummary(snapshot: MemorySnapshot): string {
  return (
    `worker rss ${snapshot.rssMb}MB (heap ${snapshot.heapMb}MB); ` +
    `host memory available ${snapshot.hostAvailableMb}MB of ${snapshot.hostTotalMb}MB; ` +
    `swap ${snapshot.swapUsedPercent}% used (${snapshot.swapTotalMb - snapshot.swapFreeMb}MB of ${snapshot.swapTotalMb}MB)`
  );
}
