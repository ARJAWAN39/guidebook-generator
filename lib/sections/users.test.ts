import { describe, expect, it } from "vitest";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import {
  buildUsersSteps,
  isUsersStep,
  renderUsersSection,
  USERS_SECTION_TITLE,
  usersSection,
  usersStepKeys,
} from "./section-7-users";

const CTX: SiteDiscoveryContext = {
  siteUrl: "https://example.test/wp-admin/",
  adminUrl: "https://example.test/wp-admin/",
  adminMenus: [
    { title: "Users", url: "users.php", subItems: [{ title: "Add User", url: "user-new.php" }] },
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
  return renderUsersSection({
    steps: steps.map(executed),
    renderScreenshot,
    missingNote: "Screenshot missing.",
  });
}

describe("Chapter 18 Users & Roles", () => {
  it("builds nine read-only steps in reading order", () => {
    const built = buildUsersSteps(1);
    expect(built.steps).toHaveLength(9);
    expect(built.nextIndex).toBe(10);
    expect(built.steps.map((step) => step.id)).toEqual([
      "users-open",
      "users-list",
      "users-search",
      "users-add",
      "users-form",
      "users-role",
      "users-profile",
      "users-password",
      "users-sessions",
    ]);
    expect(usersStepKeys()).toEqual([
      "open",
      "list",
      "search",
      "add",
      "form",
      "role",
      "profile",
      "password",
      "sessions",
    ]);
    for (const step of built.steps) {
      expect(step.sectionTitle).toBe(USERS_SECTION_TITLE);
      expect(step.highlightSelectors).toHaveLength(1);
      expect(step.labels).toHaveLength(1);
      expect(step.action).toBe("click");
      expect(step.preferPlanHighlights).toBe(true);
      expect(isUsersStep(step)).toBe(true);
    }
    expect(built.steps.find((step) => step.id === "users-form")?.urlPath).toBe("user-new.php");
    expect(built.steps.find((step) => step.id === "users-profile")?.urlPath).toBe("profile.php");
    expect(built.steps.find((step) => step.id === "users-sessions")?.urlPath).toBe("profile.php");
  });

  it("owns only its own users- steps, never a legacy user plan", () => {
    const userStep = buildUsersSteps(1).steps[0];
    expect(usersSection.ownsPlanStep(userStep)).toBe(true);
    expect(
      usersSection.ownsPlanStep({
        id: "step-18",
        stepNumber: 1,
        sectionTitle: "18. User Management",
        title: "Create a WordPress User",
        instruction: "Open user-new.php",
        urlPath: "user-new.php",
        action: "navigate",
        highlightSelectors: ["#createuser"],
        figureCaption: "Figure 18",
      }),
    ).toBe(false);
  });

  it("renders all nine figures with stable 18.x labels and role guidance", () => {
    const steps = buildUsersSteps(1).steps;
    const md = render(steps);
    expect(md).toContain("## 18. Users & Roles");
    expect(md).toContain("### 18.1 Open Users");
    for (let i = 1; i <= 9; i++) {
      expect(md).toContain(`Figure 18.${i} —`);
    }
    expect(md).not.toContain("Figure 18.10");
    expect(md).toContain("**The roles at a glance.**");
    expect(md).toContain("**Administrator**");
    expect(md).toContain("**Editor**");
    expect(md).toContain("**Author**");
    expect(md).toContain("**Contributor**");
    expect(md).toContain("**Subscriber**");
    expect(md).toContain("**The users red list.**");
    expect(md).toContain("Do not press **Delete**");
    expect(md).toContain("Log Out Everywhere Else");
    expect(md).toContain("Application Password");
    expect(md).toContain("WooCommerce");
    expect(md).toContain("Shinjiru Technology");
    expect(md).toContain("Account changes take effect immediately");
    expect(md).toContain("The Add User form starts empty");
    expect(md).not.toContain("Screenshot missing");
  });

  it("renders a missing figure as an explicit screenshot note", () => {
    const steps = buildUsersSteps(1).steps.filter((step) => step.id !== "users-role");
    const md = render(steps);
    expect(md).toContain("### 18.6 Choose the User Role");
    expect(md).toContain("Screenshot missing.");
    expect(md).not.toContain("Figure 18.6 —");
  });

  it("builds from the requested start index for a combined guide", () => {
    const built = usersSection.buildSteps(CTX, 11);
    expect(built.nextIndex).toBe(20);
    expect(built.steps[0].stepNumber).toBe(11);
    expect(built.steps[0].figureCaption).toBe("Figure 11 — Users Menu");
  });
});
