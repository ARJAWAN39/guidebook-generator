import { describe, expect, it } from "vitest";
import { classifyStep, taskOwnerFor, TASK_OWNERS } from "./step-dispatch";
import type { PlanStep } from "../ai/planner";

function fakeStep(partial: Partial<PlanStep> & { id: string }): PlanStep {
  return {
    stepNumber: 1,
    sectionTitle: "t",
    title: "T",
    instruction: "x",
    urlPath: "index.php",
    action: "navigate",
    highlightSelectors: [],
    figureCaption: "f",
    ...partial,
  } as PlanStep;
}

describe("step-dispatch", () => {
  it("routes login, entry and el1 steps to their owners", () => {
    const login = classifyStep(
      fakeStep({ id: "section-login-portal", title: "WordPress Login Portal", urlPath: "wp-login.php" }),
    );
    expect(login.task?.owner.prefix).toBe("login-");
    expect(login.task?.key).toBe("section-login-portal");

    const dash = classifyStep(
      fakeStep({ id: "section-dashboard-overview", title: "WordPress Dashboard — Left Navigation Sidebar", urlPath: "index.php" }),
    );
    expect(dash.task).toBeNull();
    expect(dash.isEntryMethodAOwned).toBe(false);

    const arrival = classifyStep(
      fakeStep({
        id: "section-arrival-elementor",
        title: "Live Public Website — Edit with Elementor Button",
        urlPath: "https://site.test/",
        targetSelector: '[id^="wp-admin-bar-elementor_edit"]',
        labels: ["Edit with Elementor"],
        highlightSelectors: ['[id^="wp-admin-bar-elementor_edit"]'],
      }),
    );
    expect(arrival.isArrivalElementorOwned).toBe(true);

    const el1 = classifyStep(fakeStep({ id: "el1-add", title: "Top Bar — Add Element" }));
    expect(el1.isEl1Owned).toBe(true);
  });

  it("routes blog, media, menus, users, settings, and el2–el11 steps to task owners with stripped keys", () => {
    expect(TASK_OWNERS.length).toBe(17);
    const blog = classifyStep(fakeStep({ id: "blog-categories", title: "Categories", urlPath: "edit.php" }));
    expect(blog.task?.owner.prefix).toBe("blog-");
    expect(blog.task?.key).toBe("categories");
    const media = classifyStep(fakeStep({ id: "media-edit-image", title: "Edit Image", urlPath: "upload.php" }));
    expect(media.task?.owner.prefix).toBe("media-");
    expect(media.task?.key).toBe("edit-image");
    const menus = classifyStep(fakeStep({ id: "menus-structure", title: "Current Menu Structure", urlPath: "nav-menus.php" }));
    expect(menus.task?.owner.prefix).toBe("menus-");
    expect(menus.task?.key).toBe("structure");
    const users = classifyStep(fakeStep({ id: "users-role", title: "User Role", urlPath: "user-new.php" }));
    expect(users.task?.owner.prefix).toBe("users-");
    expect(users.task?.key).toBe("role");
    const settings = classifyStep(fakeStep({ id: "settings-permalinks", title: "Permalink Settings", urlPath: "options-permalink.php" }));
    expect(settings.task?.owner.prefix).toBe("settings-");
    expect(settings.task?.key).toBe("permalinks");
    const el9 = classifyStep(fakeStep({ id: "el9-revisions-tab", title: "History" }));
    expect(el9.task?.owner.prefix).toBe("el9-");
    expect(el9.task?.key).toBe("revisions-tab");
    const el10 = classifyStep(fakeStep({ id: "el10-grid", title: "Widget Grid" }));
    expect(el10.task?.owner.prefix).toBe("el10-");
    expect(taskOwnerFor(fakeStep({ id: "el11-devices", title: "Responsive" }))?.key).toBe("devices");
    // Optional, capability-gated modules own their own plugin screens.
    const optional = classifyStep(fakeStep({ id: "opt-tool-cache", title: "LiteSpeed Cache", urlPath: "options-general.php?page=litespeed-cache-options" }));
    expect(optional.task?.owner.prefix).toBe("opt-");
    expect(optional.task?.key).toBe("tool-cache");
  });

  it("falls through to generic for unknown steps", () => {
    const c = classifyStep(fakeStep({ id: "misc-1", title: "Something custom" }));
    expect(c.task).toBeNull();
    expect(c.isEl1Owned).toBe(false);
    expect(c.isArrivalElementorOwned).toBe(false);
  });
});
