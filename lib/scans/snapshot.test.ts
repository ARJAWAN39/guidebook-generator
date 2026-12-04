import { describe, expect, it } from "vitest";
import {
  defaultHomePath,
  isTerminalScanStatus,
  isValidUuid,
  parseScanErrorMessage,
  safeNextPath,
} from "./snapshot";

describe("scan routing & snapshot helpers", () => {
  it("validates UUID scan identifiers cleanly", () => {
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("")).toBe(false);
  });

  it("blocks open-redirect targets on ?next=", () => {
    expect(safeNextPath("/scans/abc/screenshots", "/scan")).toBe("/scans/abc/screenshots");
    expect(safeNextPath("/guidebooks?q=shinjiru", "/scan")).toBe("/guidebooks?q=shinjiru");
    expect(safeNextPath("https://evil.example/phish", "/scan")).toBe("/scan");
    expect(safeNextPath("//evil.example/phish", "/scan")).toBe("/scan");
    expect(safeNextPath("/\\evil.example", "/scan")).toBe("/scan");
    expect(safeNextPath(undefined, "/dashboard")).toBe("/dashboard");
  });

  it("routes roles to their expected default home path", () => {
    expect(defaultHomePath("developer")).toBe("/dashboard");
    expect(defaultHomePath("admin")).toBe("/dashboard");
    expect(defaultHomePath("web_designer")).toBe("/dashboard");
    expect(defaultHomePath(null)).toBe("/scan");
  });

  it("identifies terminal scan statuses accurately", () => {
    expect(isTerminalScanStatus("completed")).toBe(true);
    expect(isTerminalScanStatus("partial")).toBe(true);
    expect(isTerminalScanStatus("blocked")).toBe(true);
    expect(isTerminalScanStatus("failed")).toBe(true);
    expect(isTerminalScanStatus("cancelled")).toBe(true);
    expect(isTerminalScanStatus("queued")).toBe(false);
    expect(isTerminalScanStatus("capturing_evidence")).toBe(false);
  });

  it("parses structured missing-figures error summaries", () => {
    const parsed = parseScanErrorMessage(
      "guidebook_missing_figures",
      "Guidebook incomplete: 2 of 82 planned core figures have no usable screenshot. Missing: 10. Update Buttons #23 Select CTA (el5-select-button) — Zero boxes detected; 11. Sections #26 Add Container (el6-add-container) — Missing pointer; and 1 more.",
    );
    expect(parsed.headline).toContain("2 of 82 planned core figures");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]?.stepNumber).toBe("23");
    expect(parsed.items[0]?.stepId).toBe("el5-select-button");
    expect(parsed.moreCount).toBe(1);
  });
});
