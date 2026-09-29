import { describe, it, expect } from "vitest";
import * as mod from "./07-container-settings";
import { SUBSECTION, verifyAll } from "./07-container-settings";

const invisiblePage = {
  locator: () => ({
    first: () => ({
      isVisible: async () => false,
      boundingBox: async () => null,
    }),
  }),
};

const throwingPage = {
  locator: () => {
    throw new Error("dom gone");
  },
};

function verifierFns(): Array<(p: never) => Promise<unknown>> {
  return Object.keys(mod)
    .filter((k) => /^verify[A-Z][A-Za-z]*$/.test(k) && k !== "verifyAll")
    .map((k) => (mod as Record<string, unknown>)[k] as (p: never) => Promise<unknown>);
}

describe("07-container-settings", () => {
  it("declares its contract", () => {
    expect(SUBSECTION.id).toBe("07-container-settings");
    expect(SUBSECTION.label).toBe("07 - Container Settings");
    expect(SUBSECTION.screenshot).toBe(`docs/screenshots/elementor/07-container-settings.png`);
    expect(SUBSECTION.options).toHaveLength(5);
    const ids = SUBSECTION.options.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const o of SUBSECTION.options) {
      expect(o.label.length).toBeGreaterThan(0);
      expect(o.selectors.length).toBeGreaterThan(0);
      expect(o.whatItIs.length).toBeGreaterThan(0);
      expect(o.howTo.length).toBeGreaterThan(0);
    }
  });

  it("exercises every option without throwing on absent controls", async () => {
    const fns = verifierFns();
    expect(fns.length).toBe(SUBSECTION.options.length);
    const seen = new Set<string>();
    for (const fn of fns) {
      const r = (await fn(invisiblePage as never)) as { optionId: string; found: boolean; status: string };
      expect(r.found).toBe(false);
      expect(r.status).toBe("not-available");
      seen.add(r.optionId);
    }
    expect([...seen].sort()).toEqual(SUBSECTION.options.map((o) => o.id).sort());
    const all = await verifyAll(invisiblePage);
    expect(all).toHaveLength(SUBSECTION.options.length);
    expect(all.every((r) => r.status === "not-available")).toBe(true);
  });

  it("never fails on a hostile page; reports not-available", async () => {
    const all = await verifyAll(throwingPage);
    expect(all).toHaveLength(SUBSECTION.options.length);
    expect(all.every((r) => r.status === "not-available")).toBe(true);
  });
});
