import type { Locator, Page } from "playwright";
import type { PlanStep } from "../../ai/planner";
import { injectVisualAnnotations } from "../../scans/visual-annotator";

/**
 * Capture owner for optional, capability-gated modules.
 *
 * These steps land on plugin admin screens whose markup nobody controls
 * (a React app, a settings page with its own layout). The generic annotator
 * needs a selector that exists; on those pages it often finds nothing and
 * the figure is refused. This owner instead waits for the screen to render
 * and then points at the best thing on it: the page heading, the main
 * panel, or the admin menu entry the reader will click.
 */
export function isOptionalModuleStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-");
}

/** Wait until the admin screen has something on it worth pointing at. */
export async function prepareOptionalModuleStep(page: Page, key: string): Promise<void> {
  const ready = await page
    .waitForFunction(
      () => {
        const root = document.querySelector("#wpbody-content");
        if (!root) return false;
        const candidates = root.querySelectorAll(
          "h1, h2, h3, .wp-heading-inline, form, table, .card, .notice, .wrap > div, .wrap > form, [class*='app'] > div, [class*='root'] > div",
        );
        for (let i = 0; i < candidates.length; i++) {
          const r = candidates[i].getBoundingClientRect();
          const s = window.getComputedStyle(candidates[i]);
          if (r.width > 40 && r.height > 20 && s.display !== "none" && s.visibility !== "hidden") return true;
        }
        return false;
      },
      { timeout: 25_000 },
    )
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    process.stdout.write(
      `[optional-module:prepare:${key}] the screen rendered nothing to point at; the figure will be refused\n`,
    );
  }
}

/** Point at the most meaningful visible thing on the screen. */
export async function annotateOptionalModuleStep(
  page: Page,
  key: string,
): Promise<{ count: number; labels: string[] }> {
  const target = await page
    .evaluate(() => {
      const stale = document.querySelectorAll("[data-opt-target]");
      for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-opt-target");

      const visible = (el: Element): boolean => {
        const r = el.getBoundingClientRect();
        const s = window.getComputedStyle(el);
        return (
          r.width > 40 &&
          r.height > 20 &&
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          s.opacity !== "0"
        );
      };
      const text = (el: Element | null, fallback: string): string => {
        const raw = ((el && (el.textContent || "")) || fallback).replace(/\s+/g, " ").trim();
        return raw ? raw.slice(0, 28) : fallback;
      };
      const stamp = (el: Element, label: string) => {
        el.setAttribute("data-opt-target", "1");
        return { label };
      };

      const root = document.querySelector("#wpbody-content");
      if (root) {
        const headings = root.querySelectorAll("h1, h2, .wp-heading-inline, [class*='heading']");
        for (let i = 0; i < headings.length; i++) {
          if (!visible(headings[i])) continue;
          return stamp(headings[i], text(headings[i], "Screen"));
        }
        const panels = root.querySelectorAll(
          "form, table, .card, .notice, .wrap > div, .wrap > form, [class*='app'] > div, [class*='root'] > div",
        );
        for (let i = 0; i < panels.length; i++) {
          if (!visible(panels[i])) continue;
          const r = panels[i].getBoundingClientRect();
          // A box that covers most of the screen is not a pointer.
          if (r.width > window.innerWidth * 0.75 && r.height > window.innerHeight * 0.55) continue;
          const title = root.querySelector("h1, h2, .wp-heading-inline");
          return stamp(panels[i], text(title, document.title || "Screen"));
        }
      }

      // Last resort: the admin menu entry that led here. It always exists on
      // the screen we were sent to, and it is exactly where the reader
      // clicks to get back to it.
      const pageParam = new URL(window.location.href).searchParams.get("page");
      if (pageParam) {
        const links = document.querySelectorAll("#adminmenu a[href*='page=']");
        for (let i = 0; i < links.length; i++) {
          const href = links[i].getAttribute("href") || "";
          if (href.indexOf(`page=${pageParam}`) === -1) continue;
          if (!visible(links[i])) continue;
          return stamp(links[i], text(links[i], document.title || "Menu"));
        }
      }
      return null;
    })
    .catch(() => null);

  if (!target) {
    process.stdout.write(`[optional-module:annotate:${key}] no usable target on this screen\n`);
    return { count: 0, labels: [] };
  }

  const result = await injectVisualAnnotations(page, {
    stepNumber: 0,
    highlightSelectors: ['[data-opt-target="1"]'],
    calloutText: target.label,
    labels: [target.label],
  });
  return { count: result.count, labels: result.labels };
}

/** Viewport screenshot with the usual privacy masks. */
export async function captureOptionalModuleScreenshot(
  page: Page,
  mask?: Locator[],
): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if ((await account.count().catch(() => 0)) > 0) masks.push(account);

  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(masks.length > 0 ? { mask: masks, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(2000).catch(() => undefined);
    }
  }
  return null;
}

/** Clear the stamp so the next step starts clean. */
export async function restoreOptionalModuleStep(page: Page, key: string): Promise<void> {
  await page
    .evaluate(() => {
      const stale = document.querySelectorAll("[data-opt-target]");
      for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-opt-target");
    })
    .catch(() => undefined);
  process.stdout.write(`[optional-module:restore:${key}] screen reviewed, nothing changed\n`);
}
