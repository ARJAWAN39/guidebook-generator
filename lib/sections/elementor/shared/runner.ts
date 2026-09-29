/**
 * Shared runner for Elementor usage subsections.
 * Behavior identical to the original section-3-elementor-usage.ts helpers:
 * per-selector fallbacks, absent controls return "not available" (never a
 * failure), real errors are wrapped and always name the step.
 */
import type { EditableOption, UsagePage, UsageStepResult } from "./types";

export function logUsage(step: string, message: string): void {
  process.stdout.write(`[elementor-usage:${step}] ${message}\n`);
}

/**
 * Uniform wrapper: every option function runs inside this so failures always
 * name the subsection id, the option id, and the step.
 */
export async function runUsageStep<T>(
  step: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logUsage(step, `FAILED: ${detail}`);
    throw new Error(`Elementor usage step "${step}" failed: ${detail}`);
  }
}

/**
 * Locate an option via its selector fallbacks. Returns a "not available"
 * result when nothing matches — never throws for absent controls.
 */
export async function locateOption(
  page: UsagePage,
  subsectionId: string,
  option: EditableOption,
): Promise<UsageStepResult> {
  for (const selector of option.selectors) {
    try {
      const target = page.locator(selector).first();
      if (await target.isVisible()) {
        const box = await target.boundingBox();
        return { optionId: option.id, label: option.label, found: true, status: "present", box };
      }
    } catch {
      // Try the next selector.
    }
  }
  return {
    optionId: option.id,
    label: option.label,
    found: false,
    status: "not-available",
    box: null,
    note: `Not available in this install (${subsectionId}/${option.id})`,
  };
}
