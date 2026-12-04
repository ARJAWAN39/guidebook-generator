import { describe, expect, it } from "vitest";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import {
  buildSettingsSteps,
  isSettingsStep,
  renderSettingsSection,
  SETTINGS_SECTION_TITLE,
  settingsSection,
  settingsStepKeys,
} from "./section-8-settings";

const CTX: SiteDiscoveryContext = {
  siteUrl: "https://example.test/wp-admin/",
  adminUrl: "https://example.test/wp-admin/",
  adminMenus: [
    {
      title: "Settings",
      url: "options-general.php",
      subItems: [
        { title: "General", url: "options-general.php" },
        { title: "Permalinks", url: "options-permalink.php" },
      ],
    },
  ],
  detectedComponents: ["Elementor"],
  postTypes: [],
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

function render(steps: PlanStep[]): string {
  return renderSettingsSection({
    steps: steps.map(executed),
    renderScreenshot,
    missingNote: "Screenshot missing.",
  });
}

describe("Chapter 19 Settings & Site Health", () => {
  it("builds nine read-only steps in reading order", () => {
    const built = buildSettingsSteps(1);
    expect(built.steps).toHaveLength(9);
    expect(built.nextIndex).toBe(10);
    expect(built.steps.map((step) => step.id)).toEqual([
      "settings-open",
      "settings-general",
      "settings-writing",
      "settings-reading",
      "settings-discussion",
      "settings-media",
      "settings-permalinks",
      "settings-privacy",
      "settings-site-health",
    ]);
    expect(settingsStepKeys()).toEqual([
      "open",
      "general",
      "writing",
      "reading",
      "discussion",
      "media",
      "permalinks",
      "privacy",
      "site-health",
    ]);
    for (const step of built.steps) {
      expect(step.sectionTitle).toBe(SETTINGS_SECTION_TITLE);
      expect(step.highlightSelectors).toHaveLength(1);
      expect(step.labels).toHaveLength(1);
      expect(step.action).toBe("click");
      expect(step.preferPlanHighlights).toBe(true);
      expect(isSettingsStep(step)).toBe(true);
    }
    expect(built.steps.find((step) => step.id === "settings-general")?.urlPath).toBe("options-general.php");
    expect(built.steps.find((step) => step.id === "settings-permalinks")?.urlPath).toBe("options-permalink.php");
    expect(built.steps.find((step) => step.id === "settings-privacy")?.urlPath).toBe("options-privacy.php");
    expect(built.steps.find((step) => step.id === "settings-site-health")?.urlPath).toBe("site-health.php");
  });

  it("waits for the Site Health status to settle before analysis", () => {
    const health = buildSettingsSteps(1).steps.find((step) => step.id === "settings-site-health");
    expect(health?.prepareBeforeAnalysis).toBe(true);
    expect(health?.highlightSelectors).toEqual([".health-check-body"]);
    expect(health?.labels).toEqual(["Site Health Status"]);
  });

  it("owns only its own settings- steps, never a legacy settings plan", () => {
    const settingsStep = buildSettingsSteps(1).steps[0];
    expect(settingsSection.ownsPlanStep(settingsStep)).toBe(true);
    expect(
      settingsSection.ownsPlanStep({
        id: "step-19",
        stepNumber: 1,
        sectionTitle: "19. WordPress Settings",
        title: "Review General Settings",
        instruction: "Open options-general.php",
        urlPath: "options-general.php",
        action: "navigate",
        highlightSelectors: ["#blogname"],
        figureCaption: "Figure 19",
      }),
    ).toBe(false);
  });

  it("renders all nine figures with stable 19.x labels and safety guidance", () => {
    const steps = buildSettingsSteps(1).steps;
    const md = render(steps);
    expect(md).toContain("## 19. Settings & Site Health");
    expect(md).toContain("### 19.1 Open Settings");
    for (let i = 1; i <= 9; i++) {
      expect(md).toContain(`Figure 19.${i} —`);
    }
    expect(md).not.toContain("Figure 19.10");
    expect(md).toContain("**The core screens at a glance.**");
    expect(md).toContain("**General Settings**");
    expect(md).toContain("**Writing Settings**");
    expect(md).toContain("**Reading Settings**");
    expect(md).toContain("**Discussion Settings**");
    expect(md).toContain("**Media Settings**");
    expect(md).toContain("**Permalink Settings**");
    expect(md).toContain("**Privacy Settings**");
    expect(md).toContain("**Site Health Status**");
    expect(md).toContain("**The settings red list.**");
    expect(md).toContain("Save Changes");
    expect(md).toContain("Site Address");
    expect(md).toContain("Permalink Structure");
    expect(md).toContain("Create Draft Page");
    expect(md).toContain("Copy site info");
    expect(md).toContain("Info");
    expect(md).toContain("Shinjiru Technology");
    expect(md).toContain("**Review before you change.**");
    expect(md).toContain("**Who can change what.**");
    expect(md).toContain("**Users are separate.**");
    expect(md).not.toContain("read-only preview");
    expect(md).not.toContain("Screenshot missing");
  });

  it("renders a missing figure as an explicit screenshot note", () => {
    const steps = buildSettingsSteps(1).steps.filter((step) => step.id !== "settings-permalinks");
    const md = render(steps);
    expect(md).toContain("### 19.7 Review Permalink Settings");
    expect(md).toContain("Screenshot missing.");
    expect(md).not.toContain("Figure 19.7 —");
  });

  it("omits 19.9 Site Health cleanly when unavailable without a missing-screenshot note", () => {
    const steps = buildSettingsSteps(1).steps.filter((step) => step.id !== "settings-site-health");
    const md = render(steps);
    expect(md).toContain("### 19.8 Review Privacy Settings");
    expect(md).not.toContain("### 19.9 Review Site Health Status");
    expect(md).not.toContain("Screenshot missing.");
  });

  it("builds from the requested start index for a combined guide", () => {
    const built = settingsSection.buildSteps(CTX, 11);
    expect(built.nextIndex).toBe(20);
    expect(built.steps[0].stepNumber).toBe(11);
    expect(built.steps[0].figureCaption).toBe("Figure 11 — Settings Menu");
  });
});
