import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  SUBSECTIONS,
  allOptionIds,
  groupedOptionIds,
  verifyEverything,
} from "./section-3-elementor-usage";

const invisiblePage = {
  locator: () => ({
    first: () => ({
      isVisible: async () => false,
      boundingBox: async () => null,
    }),
  }),
};

describe("elementor usage index", () => {
  it("aggregates 12 ordered subsections with unique option ids", () => {
    expect(SUBSECTIONS.map((s) => s.id)).toEqual([
      "01-editor-overview",
      "02-main-menu",
      "03-site-settings",
      "04-page-settings",
      "05-widget-panel",
      "06-inspector",
      "07-container-settings",
      "08-context-menu",
      "09-responsive",
      "10-templates",
      "11-history-navigator",
      "12-publishing-shortcuts",
    ]);
    const ids = allOptionIds();
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SUBSECTIONS) {
      expect(s.screenshot).toBe(`docs/screenshots/elementor/${s.id}.png`);
    }
  });

  it("holds no option data or selectors itself", () => {
    const src = readFileSync(new URL("./section-3-elementor-usage.ts", import.meta.url), "utf-8");
    expect(src).not.toMatch(/selectors\s*:/);
    expect(src).not.toMatch(/whatItIs/);
  });

  it("groups cover every option and verifies everything without throwing", async () => {
    const grouped = groupedOptionIds().flatMap((g) => g.ids).sort();
    expect(grouped).toEqual([...allOptionIds()].sort());
    const results = await verifyEverything(invisiblePage);
    expect(results).toHaveLength(allOptionIds().length);
    expect(results.every((r) => r.status === "not-available")).toBe(true);
  });
});
