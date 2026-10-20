import { describe, expect, it } from "vitest";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import {
  buildMenusSteps,
  isMenusStep,
  MENUS_SECTION_TITLE,
  menusHasElementsKit,
  menuStepKeys,
  renderMenusSection,
  menusSection,
} from "./section-6-menus";

const CTX: SiteDiscoveryContext = {
  siteUrl: "https://example.test/wp-admin/",
  adminUrl: "https://example.test/wp-admin/",
  adminMenus: [
    { title: "Pages", url: "edit.php?post_type=page" },
    { title: "Appearance", url: "themes.php" },
  ],
  detectedComponents: ["Elementor"],
  postTypes: [],
};

const ELEMENTS_KIT_CTX: SiteDiscoveryContext = {
  ...CTX,
  adminMenus: [...CTX.adminMenus, { title: "ElementsKit", url: "admin.php?page=elementskit" }],
};

function executed(step: PlanStep): ExecutedStep {
  return {
    step,
    success: true,
    screenshotUrl: `https://img.test/${step.id}.png`,
    evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
  };
}

function renderScreenshot(step?: ExecutedStep, captionTitle?: string, figureLabel?: string): string {
  if (!step) return "";
  return `![Figure ${figureLabel || "?"} — ${captionTitle || "?"}](${step.screenshotUrl})`;
}

function render(steps: PlanStep[], hasElementsKit: boolean): string {
  return renderMenusSection({
    steps: steps.map(executed),
    hasElementsKit,
    renderScreenshot,
    missingNote: "Screenshot missing.",
  });
}

describe("Chapter 17 Menus", () => {
  it("builds nine core steps in reading order, all single-target", () => {
    const built = buildMenusSteps(1, false);
    expect(built.steps).toHaveLength(9);
    expect(built.nextIndex).toBe(10);
    expect(built.steps.map((step) => step.id)).toEqual([
      "menus-open",
      "menus-structure",
      "menus-locations-tab",
      "menus-locations",
      "menus-offcanvas",
      "menus-item-edit",
      "menus-item-settings",
      "menus-add",
      "menus-reorder",
    ]);
    for (const step of built.steps) {
      expect(step.sectionTitle).toBe(MENUS_SECTION_TITLE);
      expect(step.highlightSelectors).toHaveLength(1);
      expect(step.labels).toHaveLength(1);
      expect(step.action).toBe("click");
      expect(isMenusStep(step)).toBe(true);
    }
    expect(built.steps.find((step) => step.id === "menus-locations")?.urlPath).toBe(
      "nav-menus.php?action=locations",
    );
    expect(built.steps.find((step) => step.id === "menus-item-settings")?.prepareBeforeAnalysis).toBe(true);
  });

  it("adds the ElementsKit figure only when the plugin is present", () => {
    expect(menuStepKeys(false)).toEqual([
      "open",
      "structure",
      "locations-tab",
      "locations",
      "offcanvas",
      "item-edit",
      "item-settings",
      "add",
      "reorder",
    ]);
    expect(menusHasElementsKit(CTX)).toBe(false);
    expect(menusHasElementsKit(ELEMENTS_KIT_CTX)).toBe(true);
    const withMega = buildMenusSteps(1, true);
    expect(withMega.steps).toHaveLength(10);
    expect(withMega.steps[withMega.steps.length - 1].id).toBe("menus-mega");
    expect(menusSection.buildSteps(ELEMENTS_KIT_CTX, 1).steps).toHaveLength(10);
    expect(menusSection.buildSteps(CTX, 1).steps).toHaveLength(9);
  });

  it("owns only its own menus- steps, never a legacy nav-menus plan", () => {
    const menuStep = buildMenusSteps(1, false).steps[0];
    expect(menusSection.ownsPlanStep(menuStep)).toBe(true);
    expect(
      menusSection.ownsPlanStep({
        id: "step-9",
        stepNumber: 1,
        sectionTitle: "9. Header Navigation & Menu Management",
        title: "Navigation Menus Configuration",
        instruction: "Open nav-menus.php",
        urlPath: "nav-menus.php",
        action: "navigate",
        highlightSelectors: ["#menu-to-edit"],
        figureCaption: "Figure 9",
      }),
    ).toBe(false);
  });

  it("renders all core figures with stable 17.x labels and red-list warnings", () => {
    const steps = buildMenusSteps(1, false).steps;
    const md = render(steps, false);
    expect(md).toContain("## 17. Menus");
    expect(md).toContain("### 17.1 Open Appearance → Menus");
    for (let i = 1; i <= 9; i++) {
      expect(md).toContain(`Figure 17.${i} —`);
    }
    expect(md).not.toContain("Figure 17.10");
    expect(md).not.toContain("ElementsKit Mega Menu");
    expect(md).toContain("### 17.5 Check the Off-Canvas Menu");
    expect(md).toContain("**The menu red list.**");
    expect(md).toContain("Do not touch");
    expect(md).toContain("WordPress basics");
    expect(md).toContain("preview");
    expect(md).toContain("Media Library");
    expect(md).toContain("Shinjiru Technology");
    expect(md).not.toContain("Screenshot missing");
  });

  it("renders the capability-gated ElementsKit figure in the last slot", () => {
    const steps = buildMenusSteps(1, true).steps;
    const md = render(steps, true);
    expect(md).toContain("### 17.10 ElementsKit Mega Menu");
    expect(md).toContain("Figure 17.10 — ElementsKit Mega Menu");
    expect(md).toContain("Mega Menu Toggle");
  });

  it("renders a missing figure as an explicit screenshot note", () => {
    const steps = buildMenusSteps(1, false).steps;
    const withoutStructure = steps.filter((step) => step.id !== "menus-structure");
    const md = render(withoutStructure, false);
    expect(md).toContain("### 17.2 Review the Menu Structure");
    expect(md).toContain("Screenshot missing.");
    expect(md).not.toContain("Figure 17.2 —");
  });
});
