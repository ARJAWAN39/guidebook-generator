import { describe, expect, it } from "vitest";
import { matchPlanStep } from "./plan-match";

describe("matchPlanStep", () => {
  it("prefers an exact title over a broad whole-site URL", () => {
    const plan = [
      { title: "Live Public Website — Edit with Elementor", urlPath: "https://gx.six.my" },
      { title: "All Posts", urlPath: "edit.php" },
      { title: "Add Post", urlPath: "edit.php" },
    ];

    expect(matchPlanStep(plan, { title: "Add Post", url: "https://gx.six.my/wp-admin/edit.php" })).toBe(plan[2]);
    expect(matchPlanStep(plan, { title: "All Posts", url: "https://gx.six.my/wp-admin/edit.php" })).toBe(plan[1]);
  });

  it("does not match an empty urlPath", () => {
    const plan = [{ title: "Other", urlPath: "" }];
    expect(matchPlanStep(plan, { title: "All Posts", url: "https://gx.six.my/wp-admin/edit.php" })).toBeUndefined();
  });

  it("falls back to a non-empty URL when the title is unknown", () => {
    const plan = [{ title: "Posts list", urlPath: "edit.php" }];
    expect(matchPlanStep(plan, { title: "Captured screen", url: "https://gx.six.my/wp-admin/edit.php" })).toBe(plan[0]);
  });
});
