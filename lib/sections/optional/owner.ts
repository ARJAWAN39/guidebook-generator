import type { Locator, Page } from "playwright";
import type { PlanStep } from "../../ai/planner";
import { injectVisualAnnotations } from "../../scans/visual-annotator";

/**
 * Capture owner for optional, capability-gated modules (e.g. WooCommerce,
 * Site Tools).
 *
 * Follows strict Deterministic DOM-First → Vision AI fallback:
 *  1. Try the step's curated DOM highlight selectors in priority order.
 *  2. If a curated DOM selector fails (e.g. WordPress/WooCommerce UI update),
 *     return `{ count: 0 }` so run-scan.ts escalates cleanly to Vision AI
 *     (Set-of-Mark) instead of blindly boxing the page <h1> heading.
 *  3. Only uncurated third-party plugin pages fall back to generic panel/heading
 *     detection.
 */
export function isOptionalModuleStep(step: PlanStep): boolean {
  return step.id.startsWith("opt-");
}

function expandSelectors(raw?: string[]): string[] {
  if (!raw || raw.length === 0) return [];
  const out: string[] = [];
  for (const entry of raw) {
    for (const part of entry.split(",")) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

/** Wait until the admin screen renders and scroll the curated DOM target into view. */
export async function prepareOptionalModuleStep(
  page: Page,
  key: string,
  step?: PlanStep,
): Promise<void> {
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
    return;
  }

  // Dismiss WooCommerce guided-tour / modal overlays that can obscure form fields.
  await page
    .evaluate(() => {
      const dismissSelectors = [
        "button.woocommerce-tour-kit-step-controls__close-btn",
        ".woocommerce-tour-kit button[aria-label*='Close' i]",
        ".components-modal__header button[aria-label*='Close' i]",
      ];
      for (const sel of dismissSelectors) {
        const btn = document.querySelector<HTMLButtonElement>(sel);
        if (btn && btn.offsetParent !== null) btn.click();
      }
    })
    .catch(() => undefined);

  const selectors = expandSelectors(step?.highlightSelectors);
  if (selectors.length > 0) {
    const scrolled = await page
      .evaluate((sels: string[]) => {
        for (const sel of sels) {
          let el: HTMLElement | null = null;
          try {
            el = document.querySelector<HTMLElement>(sel);
          } catch {
            continue;
          }
          if (!el) continue;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
          const rect = el.getBoundingClientRect();
          if (rect.width < 20 || rect.height < 14) continue;
          el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
          return sel;
        }
        return null;
      }, selectors)
      .catch(() => null);
    if (scrolled) {
      await page.waitForTimeout(250).catch(() => undefined);
    }
  }
}

/**
 * Deterministic DOM-first annotation with clean AI fallback handoff.
 */
export async function annotateOptionalModuleStep(
  page: Page,
  key: string,
  step?: PlanStep,
): Promise<{ count: number; labels: string[] }> {
  const curatedSelectors = expandSelectors(step?.highlightSelectors);
  const curatedLabel = (step?.labels?.[0] || step?.title || "Control").trim();
  const strictCurated = Boolean(step?.preferPlanHighlights && curatedSelectors.length > 0);

  if (curatedSelectors.length > 0) {
    const domHit = await page
      .evaluate((sels: string[]) => {
        const stale = document.querySelectorAll("[data-opt-target]");
        for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-opt-target");

        for (const sel of sels) {
          let matches: NodeListOf<HTMLElement>;
          try {
            matches = document.querySelectorAll<HTMLElement>(sel);
          } catch {
            continue;
          }
          for (let i = 0; i < matches.length; i++) {
            const el = matches[i];
            const style = window.getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
            const r = el.getBoundingClientRect();
            if (r.width < 24 || r.height < 16) continue;
            if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
            el.setAttribute("data-opt-target", "1");
            return { matchedSelector: sel };
          }
        }
        return null;
      }, curatedSelectors)
      .catch(() => null);

    if (domHit) {
      process.stdout.write(
        `[optional-module:annotate:${key}] DOM-first matched "${domHit.matchedSelector}" -> "${curatedLabel}"\n`,
      );
      const result = await injectVisualAnnotations(page, {
        stepNumber: step?.stepNumber ?? 0,
        highlightSelectors: ['[data-opt-target="1"]'],
        calloutText: curatedLabel,
        labels: [curatedLabel],
      });
      return { count: result.count, labels: result.labels };
    }

    if (strictCurated) {
      // Do NOT fall back to boxing <h1> headings: returning count: 0 hands
      // control cleanly to run-scan.ts's Vision AI (Set-of-Mark) fallback!
      process.stdout.write(
        `[optional-module:annotate:${key}] curated DOM selectors missed (${curatedSelectors.join(" | ")}); handing off to Vision AI fallback\n`,
      );
      return { count: 0, labels: [] };
    }
  }

  // Generic fallback ONLY for uncurated third-party plugin pages (e.g. Site Tools).
  const target = await page
    .evaluate(() => {
      const stale = document.querySelectorAll("[data-opt-target]");
      for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-opt-target");

      const root = document.querySelector("#wpbody-content");
      if (root) {
        const panels = root.querySelectorAll(
          "form, table, .card, .notice, .wrap > div, .wrap > form, [class*='app'] > div, [class*='root'] > div",
        );
        for (let i = 0; i < panels.length; i++) {
          const pEl = panels[i] as HTMLElement;
          const r = pEl.getBoundingClientRect();
          const ps = window.getComputedStyle(pEl);
          if (r.width <= 40 || r.height <= 20 || ps.display === "none" || ps.visibility === "hidden" || ps.opacity === "0") continue;
          if (r.width > window.innerWidth * 0.75 && r.height > window.innerHeight * 0.55) continue;
          const title = root.querySelector("h1, h2, .wp-heading-inline");
          pEl.setAttribute("data-opt-target", "1");
          const pRaw = ((title && title.textContent) || document.title || "Screen").replace(/\s+/g, " ").trim();
          return { label: pRaw ? pRaw.slice(0, 28) : "Screen" };
        }
        const headings = root.querySelectorAll("h1, h2, .wp-heading-inline, [class*='heading']");
        for (let i = 0; i < headings.length; i++) {
          const hEl = headings[i] as HTMLElement;
          const hr = hEl.getBoundingClientRect();
          const hs = window.getComputedStyle(hEl);
          if (hr.width <= 40 || hr.height <= 20 || hs.display === "none" || hs.visibility === "hidden" || hs.opacity === "0") continue;
          hEl.setAttribute("data-opt-target", "1");
          const hRaw = (hEl.textContent || "Screen").replace(/\s+/g, " ").trim();
          return { label: hRaw ? hRaw.slice(0, 28) : "Screen" };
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
    stepNumber: step?.stepNumber ?? 0,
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
