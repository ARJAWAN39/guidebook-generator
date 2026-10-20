import { describe, expect, it } from "vitest";
import type { SiteDiscoveryContext } from "../ai/planner";
import type { GuideRenderContext } from "./types";
import type { ExecutedStep } from "../ai/synthesizer";
import { section1 } from "./section-1";
import { section2 } from "./section-2";
import { section3 } from "./section-3-entry";

const CTX: SiteDiscoveryContext = {
  siteUrl: "https://example.test/wp-admin/",
  adminUrl: "https://example.test/wp-admin/",
  adminMenus: [],
  detectedComponents: ["elementor"],
  postTypes: [],
};

function executed(step: ReturnType<typeof section1.buildSteps>["steps"][number]): ExecutedStep {
  return {
    step,
    success: true,
    screenshotUrl: `https://img.test/${step.id}.png`,
    evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
  };
}

const RENDER_CTX: GuideRenderContext = {
  domain: "example.test",
  cleanUrl: "https://example.test",
  businessType: "WordPress business website",
  exampleFileStem: "example",
  renderScreenshot,
  missingNote: "Screenshot missing.",
};

function renderScreenshot(
  step?: ExecutedStep,
  captionTitle?: string,
  figureLabel?: string,
): string {
  if (!step) return "";
  return `![Figure ${figureLabel || "?"} — ${captionTitle || "?"}](${step.screenshotUrl})`;
}

describe("Chapters 1–3 restructure", () => {
  it("Chapter 1 is access: one login step with one login-card target", () => {
    const built = section1.buildSteps(CTX, 1);
    expect(built.steps).toHaveLength(1);
    const login = built.steps[0];
    expect(login.id).toBe("section-login-portal");
    expect(login.targetSelector).toBe("#loginform");
    expect(login.highlightSelectors).toEqual(["#loginform"]);
    expect(section1.ownsPlanStep(login)).toBe(true);

    const md = section1.renderGuide!(
      RENDER_CTX,
      { login: [executed(login)] },
      () => undefined,
    );
    expect(md).toContain("## 1. Getting Started, Access & Safety");
    expect(md).toContain("### Signing In to WordPress");
    expect(md).toContain("Figure 1.1 — WordPress Login Portal");
    expect(md).toContain("https://example.test/wp-admin/");
  });

  it("Chapter 2 is dashboard: two single-target steps for sidebar and toolbar", () => {
    const built = section2.buildSteps(CTX, 1);
    expect(built.steps).toHaveLength(2);
    expect(built.steps.map((s) => s.highlightSelectors)).toEqual([["#adminmenu"], ["#wpadminbar"]]);
    for (const step of built.steps) {
      expect(step.highlightSelectors).toHaveLength(1);
      expect(section2.ownsPlanStep(step)).toBe(true);
    }

    const md = section2.renderGuide!(
      RENDER_CTX,
      {
        sidebar: [executed(built.steps[0])],
        toolbar: [executed(built.steps[1])],
      },
      () => undefined,
    );
    expect(md).toContain("## 2. WordPress Dashboard & Navigation");
    expect(md).toContain("Figure 2.1 — WordPress Dashboard Left Navigation Sidebar");
    expect(md).toContain("Figure 2.2 — WordPress Dashboard Top Admin Toolbar");
    expect(md).toContain("### 2.3 The Dashboard Panels");
  });

  it("Chapter 3 is Pages & Content: directory, row link, live-site button", () => {
    const built = section3.buildSteps(CTX, 1);
    expect(built.steps.map((s) => s.id)).toEqual([
      "section-pages-directory",
      "section-entry-method-b",
      "section-arrival-elementor",
    ]);
    expect(built.steps[0].highlightSelectors).toEqual(["a.page-title-action"]);
    for (const step of built.steps) {
      expect(section3.ownsPlanStep(step)).toBe(true);
    }

    const md = section3.renderGuide!(
      RENDER_CTX,
      {
        pages: [executed(built.steps[0])],
        backend: [executed(built.steps[1])],
        live: [executed(built.steps[2])],
      },
      () => undefined,
    );
    expect(md).toContain("## 3. Pages & Content");
    expect(md).toContain("### 3.1 The Pages Directory");
    expect(md).toContain("Figure 3.1 — All Pages Directory with Add New Page");
    expect(md).toContain("### 3.2 Edit an Existing Page in Elementor");
    expect(md).toContain("Figure 3.2 — Pages Directory with Edit with Elementor Row Link");
    expect(md).toContain("### 3.3 Edit from the Live Site");
    expect(md).toContain("Figure 3.3 — Live Public Website with Edit with Elementor Shortcut");
  });
});
