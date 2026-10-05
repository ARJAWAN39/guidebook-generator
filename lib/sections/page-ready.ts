import type { Page } from "playwright";

export async function waitForIconFonts(page: Page, ms = 6000): Promise<void> {
  await page.evaluate(async (timeout) => {
    const done = document.fonts.ready.then(() => true);
    const timer = new Promise<boolean>((r) => setTimeout(() => r(false), timeout));
    await Promise.race([done, timer]);
  }, ms).catch(() => undefined);
}

/**
 * Wait until a public (image-heavy) page is really painted: load event,
 * bounded network idle, lazy content triggered by scrolling, viewport images
 * decoded, hero video first frames, fonts ready, then two identical
 * screenshots in a row. Scoped to the viewport (figures are viewport shots,
 * so below-fold completeness is not waited on). Every wait is bounded and
 * logs on timeout; it never throws.
 */
export async function waitForPublicPageStable(page: Page, tag: string): Promise<void> {
  const log = (m: string) => process.stdout.write(`[${tag}] ${m}\n`);

  await page.waitForLoadState("load", { timeout: 20000 }).catch(() => log("load event not reached in 20s"));
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => log("network not idle in 6s, continuing"));

  // Sweep top→bottom so lazy images and Elementor waypoints near the top
  // fire. Coarse jumps: only the viewport matters for the figure.
  const height = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
  const limit = Math.min(height, 8000);
  for (let y = 0; y < limit; y += 1000) {
    await page.evaluate((top) => window.scrollTo(0, top), y).catch(() => undefined);
    await page.waitForTimeout(150);
  }
  // Flip near-viewport lazy images to eager; leave below-fold ones lazy so
  // they never download (viewport figure doesn't show them).
  await page.evaluate(() => {
    const imgs = document.querySelectorAll("img[loading='lazy']");
    for (let i = 0; i < imgs.length; i++) {
      const r = (imgs[i] as HTMLImageElement).getBoundingClientRect();
      if (r.top < window.innerHeight + 400) (imgs[i] as HTMLImageElement).loading = "eager";
    }
  }).catch(() => undefined);

  // Viewport images that have a src must be decoded.
  await page.waitForFunction(() => {
    const imgs = document.querySelectorAll("img");
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i] as HTMLImageElement;
      const r = img.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= window.innerHeight + 400) continue;
      if (!img.currentSrc && !img.src) continue;
      if (!img.complete || img.naturalWidth === 0) return false;
    }
    return true;
  }, undefined, { timeout: 10000 }).catch(() => log("some viewport images not decoded in 10s"));

  // Hero background videos: require first frames for in-viewport videos that
  // have a src (skip preload="none" offscreen ones that never load).
  // Load-order race: if Elementor set the video src during initial page load
  // — before our allow-route existed — the request died in the media guard
  // and never retries. Detect that (src present, zero frames) and retrigger
  // via load() so it re-fires through the allow-route, then wait again.
  const videosReady = async (timeout: number): Promise<boolean> =>
    page.waitForFunction(() => {
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        const r = v.getBoundingClientRect();
        const inView = r.bottom > 0 && r.top < window.innerHeight && r.width > 10 && r.height > 10;
        const src = v.currentSrc || v.src || v.querySelector("source")?.getAttribute("src");
        if (!src) continue;
        if (!inView && v.preload === "none" && v.readyState === 0) continue;
        if (v.readyState < 2 || v.videoWidth === 0) return false;
      }
      return true;
    }, undefined, { timeout }).then(() => true).catch(() => false);
  if (!(await videosReady(5000))) {
    const retriggered = await page.evaluate(() => {
      let n = 0;
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        if ((!v.currentSrc && !v.src) || v.readyState >= 2) continue;
        try {
          v.load();
          n++;
        } catch {
          // ignore per-element failures
        }
      }
      return n;
    }).catch(() => 0);
    if (retriggered > 0) {
      log(`retriggered ${retriggered} hero video(s) after early abort, waiting for frames`);
    }
    if (!(await videosReady(12000))) {
      log("some hero videos not ready in 12s");
    }
  }

  // Pause in-viewport videos on their first real frame: a playing video
  // makes every screenshot differ, so the identical-frames gate below would
  // always spin to timeout. A paused background video is pixel-identical in
  // a still capture.
  const pauseHeroVideos = () => page.evaluate(() => {
    const vids = document.querySelectorAll("video");
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i] as HTMLVideoElement;
      const r = v.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
      if (v.readyState >= 2 && !v.paused) v.pause();
    }
  }).catch(() => undefined);
  await pauseHeroVideos();

  await waitForIconFonts(page);

  // Back to top, then wait for Elementor entrance animations in the viewport.
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
  await page.waitForFunction(() => {
    const els = document.querySelectorAll(".elementor-invisible");
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) return false;
    }
    return true;
  }, undefined, { timeout: 5000 }).catch(() => log("elementor-invisible still in viewport"));

  // Scrolling back to top can replay background videos (Elementor replays
  // on scroll), so pause again right before the stillness gate.
  await pauseHeroVideos();

  // Final gate: two identical screenshots 600ms apart.
  let prev: Buffer | null = null;
  for (let i = 0; i < 5; i++) {
    const shot = await page.screenshot({ type: "png", animations: "disabled", timeout: 8000 }).catch(() => null);
    if (shot && prev && shot.equals(prev)) return;
    prev = shot;
    await page.waitForTimeout(600);
  }
  log("page never produced two identical frames, capturing anyway");
}
