import type { Page } from "playwright";

/**
 * Elementor editor recovery.
 *
 * The editor sometimes comes up in Elementor's "Can't Edit? / Safe Mode"
 * screen: another editing session (usually this scan's own previous session)
 * still holds the post lock, so the editor refuses to boot. The evidence
 * behind it is worthless, and every wait against it burns minutes before the
 * step finally fails.
 *
 * Elementor frees the lock after about a minute. So: see Safe Mode, wait
 * the lock out, reload once, wait for the editor to boot, and only then
 * continue. If it is still unusable, say so immediately instead of letting
 * the annotation and the screenshot time out.
 */
export type EditorState = "ready" | "safe-mode" | "loading" | "absent";

/** What the page shows, collected in one round trip. */
export interface EditorSignals {
  href: string;
  bodyText: string;
  loaderVisible: boolean;
  canvasReady: boolean;
  hasChrome: boolean;
}

/** Classify the editor from the signals on the page. */
export function classifyEditorState(signals: EditorSignals): EditorState {
  if (!signals.href.includes("action=elementor")) return "absent";
  // Elementor's "Can't Edit? / Safe Mode" screen: the post lock is still
  // held, so the editor never boots.
  if (/can't edit\?/i.test(signals.bodyText) && /safe mode/i.test(signals.bodyText)) return "safe-mode";
  if (signals.loaderVisible) return "loading";
  if (signals.canvasReady) return "ready";
  if (signals.hasChrome) return "loading";
  return "absent";
}

/** Classify the editor on the current page. One round trip, no waiting. */
export async function detectEditorState(page: Page): Promise<EditorState> {
  const signals = await page
    .evaluate(() => {
      const loader = document.querySelector("#elementor-loading, .elementor-loading") as HTMLElement | null;
      let loaderVisible = false;
      if (loader) {
        const r = loader.getBoundingClientRect();
        const s = window.getComputedStyle(loader);
        loaderVisible =
          r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
      }
      const frameEl = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
      const doc = frameEl && frameEl.contentDocument ? frameEl.contentDocument : null;
      const canvasReady = Boolean(
        doc &&
          doc.querySelector(".elementor-edit-mode") &&
          doc.querySelectorAll(".elementor-element").length > 5,
      );
      const chrome = document.querySelector(
        "#elementor-panel, .elementor-panel, #elementor-controls, .elementor-tab-control, #elementor-preview-iframe",
      );
      return {
        href: window.location.href,
        bodyText: (document.body?.innerText || "").replace(/\s+/g, " "),
        loaderVisible,
        canvasReady,
        hasChrome: Boolean(chrome),
      };
    })
    .catch(() => null);
  if (!signals) return "absent";
  return classifyEditorState(signals);
}

export interface EditorRecoveryOptions {
  /** How long to wait for the Elementor post lock to expire. */
  lockWaitMs?: number;
  /** How long to wait for the editor to boot after a reload. */
  bootWaitMs?: number;
  /** Log label. */
  tag?: string;
}

/** Poll until the editor is usable, or the budget runs out. */
async function waitForEditorBoot(page: Page, bootWaitMs: number): Promise<EditorState> {
  const deadline = Date.now() + bootWaitMs;
  let state = await detectEditorState(page);
  while (Date.now() < deadline && state !== "ready" && state !== "safe-mode" && state !== "absent") {
    await page.waitForTimeout(1000).catch(() => undefined);
    state = await detectEditorState(page);
  }
  return state;
}

/**
 * Make the editor usable, or report why it cannot be used.
 *
 * Only the Safe Mode (post lock) case is repaired here: the lock expires on
 * its own, so waiting it out and reloading once is the honest fix. A page
 * that is merely still loading is left to the section's own readiness wait,
 * so the normal cold-boot path is not slowed down.
 */
export async function ensureEditorReady(page: Page, options: EditorRecoveryOptions = {}): Promise<EditorState> {
  const tag = options.tag ?? "editor-recovery";
  const lockWaitMs = options.lockWaitMs ?? 65_000;
  const bootWaitMs = options.bootWaitMs ?? 30_000;

  let state = await detectEditorState(page);
  if (state !== "safe-mode") return state;

  process.stdout.write(
    `[${tag}] editor offered Safe Mode (post lock held); waiting ${Math.round(lockWaitMs / 1000)}s for the lock to clear\n`,
  );
  await page.waitForTimeout(lockWaitMs).catch(() => undefined);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
  state = await waitForEditorBoot(page, bootWaitMs);
  if (state === "ready") {
    process.stdout.write(`[${tag}] editor recovered after the lock cleared\n`);
  } else {
    process.stdout.write(`[${tag}] editor still unusable after the lock wait (state=${state})\n`);
  }
  return state;
}
