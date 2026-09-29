import { describe, it, expect } from "vitest";
import { locateOption, runUsageStep } from "./runner";
import type { EditableOption, UsagePage } from "./types";

const throwingPage: UsagePage = {
  locator: () => {
    throw new Error("dom gone");
  },
};

const option: EditableOption = {
  id: "o",
  label: "O",
  panel: 0 as never,
  selectors: ["#x"],
  whatItIs: "w",
  whenToUse: "w",
  howTo: ["h"],
  source: "assumed-awaiting-screenshot",
};

describe("shared runner", () => {
  it("wraps real errors with the step name", async () => {
    await expect(runUsageStep("99-sub:opt:verify", async () => {
      throw new Error("boom");
    })).rejects.toThrow('Elementor usage step "99-sub:opt:verify" failed: boom');
  });

  it("reports not-available instead of failing on hostile pages", async () => {
    const r = await locateOption(throwingPage, "99-sub", option);
    expect(r).toMatchObject({ optionId: "o", found: false, status: "not-available" });
    expect(r.note).toContain("99-sub/o");
  });
});
