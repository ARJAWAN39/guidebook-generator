import { describe, expect, it } from "vitest";
import { memorySnapshot, memorySummary } from "./memory";

describe("memory snapshot", () => {
  it("reports the host memory and swap in megabytes", () => {
    const snapshot = memorySnapshot();
    expect(snapshot.hostTotalMb).toBeGreaterThan(0);
    expect(snapshot.hostAvailableMb).toBeGreaterThanOrEqual(0);
    expect(snapshot.rssMb).toBeGreaterThan(0);
    expect(snapshot.swapUsedPercent).toBeGreaterThanOrEqual(0);
    expect(snapshot.swapUsedPercent).toBeLessThanOrEqual(100);
  });

  it("summarises the pressure in one line", () => {
    const summary = memorySummary(memorySnapshot());
    expect(summary).toContain("host memory available");
    expect(summary).toContain("swap");
  });
});
