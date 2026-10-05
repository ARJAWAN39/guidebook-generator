import type { Page } from "playwright";
import { waitForIconFonts } from "../sections/page-ready";

/**
 * Pause every video on the page AND inside the Elementor preview iframe.
 * A playing 4K background video pegs weak CPUs (software decode), starving
 * the renderer until even screenshot IPC times out — measured 36s of dead
 * screenshots on editor steps while the video streamed. Pausing stops decode
 * instantly (download may trickle on, harmlessly); the frozen frame still
 * shows painted content. Flat evaluates only (no arrow helpers).
 */
export async function pauseEditorVideos(targetPage: Page): Promise<void> {
  try {
    await targetPage.evaluate(() => {
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        if (!v.paused) v.pause();
      }
    }).catch(() => undefined);
    const frameEl = await targetPage.$("#elementor-preview-iframe").catch(() => null);
    const frame = frameEl ? await frameEl.contentFrame().catch(() => null) : null;
    if (frame) {
      await frame.evaluate(() => {
        const vids = document.querySelectorAll("video");
        for (let i = 0; i < vids.length; i++) {
          const v = vids[i] as HTMLVideoElement;
          if (!v.paused) v.pause();
        }
      }).catch(() => undefined);
    }
  } catch {
    // never break capture
  }
}

export async function settlePage(page: Page) {
  const currentUrl = page.url();
  const isElementor = currentUrl.includes("action=elementor") || currentUrl.includes("elementor");

  if (isElementor) {
    try {
      // 1. Wait for Elementor loading overlay to be hidden or removed (up to 6s)
      await page.waitForSelector("#elementor-loading", { state: "hidden", timeout: 6_000 }).catch(() => undefined);

      // 2. Wait for Elementor panel and widgets or inspector controls to hydrate (up to 5s)
      await page.waitForFunction(() => {
        const loader = document.querySelector("#elementor-loading");
        const loaderHidden = !loader || window.getComputedStyle(loader).display === "none" || window.getComputedStyle(loader).opacity === "0";
        const hasContent =
          document.querySelectorAll("#elementor-panel, .elementor-panel, .elementor-element, #elementor-preview-iframe, #elementor-controls, .elementor-tab-control, #elementor-panel-page-editor, .elementor-element-wrapper").length > 0;
        return loaderHidden && hasContent;
      }, { timeout: 5_000 }).catch(() => undefined);

      // 3. Dismiss any template/library modal or welcome popup if present
      await page.locator(".elementor-templates-modal__header__close-button, .dialog-close-button, [aria-label*='close' i]").first().click({ timeout: 1000 }).catch(() => undefined);

      // 4. Wait for preview iframe to finish loading its DOM
      const iframeElement = await page.$("#elementor-preview-iframe");
      if (iframeElement) {
        const frame = await iframeElement.contentFrame();
        if (frame) {
          await frame.waitForLoadState("domcontentloaded", { timeout: 4_000 }).catch(() => undefined);
          await frame.waitForSelector("body.elementor-page, .elementor-element", { state: "attached", timeout: 4_000 }).catch(() => undefined);
        }
      }

      // 5. Wait for icon fonts, then a short pause for CSS settling
      await waitForIconFonts(page);
      await page.waitForTimeout(300);
      return;
    } catch {
      // Non-fatal, continue with standard wait
    }
  }

  await page.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(150);
}
