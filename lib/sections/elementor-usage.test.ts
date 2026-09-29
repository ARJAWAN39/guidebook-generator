import { describe, it, expect } from "vitest";
import {
  ELEMENTOR_OPTIONS,
  ElementorPanel,
  getOption,
  groupedOptionIds,
  optionsByPanel,
  verifyAllOptions,
  verifyPublishButton,
  verifyWidgetSearch,
} from "./section-3-elementor-usage";

describe("elementor usage catalog", () => {
  it("has unique ids and complete metadata for every option", () => {
    const ids = ELEMENTOR_OPTIONS.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    for (const o of ELEMENTOR_OPTIONS) {
      expect(o.label.length).toBeGreaterThan(0);
      expect(o.selectors.length).toBeGreaterThan(0);
      expect(o.whatItIs.length).toBeGreaterThan(0);
      expect(o.whenToUse.length).toBeGreaterThan(0);
      expect(o.howTo.length).toBeGreaterThan(0);
    }
  });

  it("covers every Image 1 group", () => {
    const byPanel = (p: ElementorPanel) => optionsByPanel(p).map((o) => o.id);
    expect(byPanel(ElementorPanel.WidgetPanel)).toEqual(
      expect.arrayContaining(["panel-tabs", "widget-search", "atomic-elements", "custom-widget-ai"]),
    );
    expect(byPanel(ElementorPanel.Navigator)).toEqual(
      expect.arrayContaining(["navigator-toggle", "navigator-tree", "navigator-row-toggle"]),
    );
    expect(byPanel(ElementorPanel.Responsive)).toEqual(
      expect.arrayContaining(["device-desktop", "device-tablet", "device-mobile"]),
    );
    expect(byPanel(ElementorPanel.Publishing)).toEqual(
      expect.arrayContaining(["publish-button", "publish-settings"]),
    );
  });

  it("groups cover every option exactly once", () => {
    const grouped = groupedOptionIds().flatMap((g) => g.ids).sort();
    expect(grouped).toEqual([...ELEMENTOR_OPTIONS.map((o) => o.id)].sort());
  });

  it("verifies options against a page and names failures", async () => {
    const page = {
      locator(selector: string) {
        return {
          first: () => ({
            isVisible: async () => selector.includes("search"),
            boundingBox: async () => ({ x: 1, y: 2, width: 3, height: 4 }),
          }),
        };
      },
    };
    const single = await verifyWidgetSearch(page);
    expect(single).toMatchObject({ optionId: "widget-search", found: true });
    const missing = await verifyPublishButton(page);
    expect(missing.found).toBe(false);
    const all = await verifyAllOptions(page);
    expect(all).toHaveLength(ELEMENTOR_OPTIONS.length);
    expect(getOption("nope")).toBeUndefined();
    expect(optionsByPanel(ElementorPanel.History).map((o) => o.id)).toEqual(["history-open"]);
    expect(optionsByPanel(ElementorPanel.TopBar).map((o) => o.id)).toEqual(
      expect.arrayContaining(["topbar-menu", "topbar-add", "topbar-history", "document-switcher", "topbar-preview"]),
    );
  });
});
