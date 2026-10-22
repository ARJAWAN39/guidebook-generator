import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";

const SCRIPT = path.join(process.cwd(), "scripts", "pause-neighbour-stacks.sh");

function run(args: string[], env: Record<string, string | undefined> = {}): string {
  try {
    return execFileSync("bash", [SCRIPT, ...args], {
      encoding: "utf-8",
      env: {
        ...process.env,
        // A scratch state file so a test never touches the real one.
        PAUSE_STATE_FILE: "/tmp/guidebook-pause-test-state.tsv",
        ...env,
      },
    });
  } catch (error) {
    // A non-zero exit is part of the contract (for example: no --yes yet).
    const failure = error as { stdout?: string };
    return failure.stdout || "";
  }
}

describe("pause-neighbour-stacks", () => {
  it("does nothing without an allow-list", () => {
    const output = run(["start", "--yes", "--dry-run"], { NEIGHBOUR_CONTAINERS: "" });
    expect(output).toContain("No NEIGHBOUR_CONTAINERS allow-list set");
  });

  it("refuses containers that are not ours, even when allow-listed", () => {
    const output = run(["start", "--yes", "--dry-run"], {
      NEIGHBOUR_CONTAINERS: "autoqc-staging-api-1 guidebook-gen-web-1",
    });
    expect(output).toContain("Refusing to pause autoqc-staging-api-1");
    expect(output).toContain("Refusing to pause guidebook-gen-web-1");
  });

  it("lists our own container in a dry run and changes nothing", () => {
    const output = run(["start", "--yes", "--dry-run", "--ttl", "90"], {
      NEIGHBOUR_CONTAINERS: "uptime-kuma",
    });
    expect(output).toContain("uptime-kuma");
    expect(output).toMatch(/Would pause|Skip uptime-kuma/);
    expect(output).toContain("Dry run: nothing was changed.");
  });

  it("requires confirmation before it touches anything", () => {
    const output = run(["start"], { NEIGHBOUR_CONTAINERS: "uptime-kuma" });
    expect(output).toContain("About to pause");
  });
});
