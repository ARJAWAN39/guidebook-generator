import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { annotateBlogStep, prepareBlogStep } from "./section-4-blog";
import { annotateMediaStep, prepareMediaStep } from "./section-5-media";

describe("ERR-022 & ERR-023: Blog WP 6.7+ rows and Media Edit Image fallback", () => {
  it("blog scheduling and excerpt match WP 6.7+/7.x Date -> Immediately and Excerpt -> (no excerpt) rows", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.route("https://example.test/wp-admin/post.php?post=427&action=edit", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: `
        <!doctype html>
        <html>
          <body style="margin:0;font-family:sans-serif;">
            <div id="wpadminbar" style="height:32px;"></div>
            <div id="adminmenu" style="width:160px;height:600px;float:left;"></div>
            <div class="interface-interface-skeleton">
              <button aria-label="Settings" aria-pressed="true" style="position:fixed;top:40px;right:120px;">Settings</button>
              <div class="editor-sidebar" style="position:fixed;top:80px;right:0;width:280px;height:700px;background:#fff;border-left:1px solid #ddd;padding:12px;">
                <div class="editor-sidebar__panel-tabs">
                  <button type="button" id="post-tab">Post</button>
                </div>
                <div class="editor-post-summary">
                  <div class="editor-post-panel__row" id="excerpt-row" style="padding:8px 0;">
                    <div class="editor-post-panel__row-label">Excerpt</div>
                    <div class="editor-post-panel__row-control">
                      <button type="button" id="excerpt-btn">(no excerpt)</button>
                    </div>
                  </div>
                  <div class="editor-post-panel__row" id="date-row" style="padding:8px 0;">
                    <div class="editor-post-panel__row-label">Date</div>
                    <div class="editor-post-panel__row-control">
                      <button type="button" id="date-btn">Immediately</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <script>
              window.wp = {
                data: {
                  select: function (store) {
                    if (store === 'core/editor') return { getCurrentPostId: function () { return 427; } };
                    return null;
                  }
                }
              };
            </script>
          </body>
        </html>
      `,
        });
      });
      await page.goto("https://example.test/wp-admin/post.php?post=427&action=edit", { waitUntil: "domcontentloaded" });

      await prepareBlogStep(page, "scheduling");
      const schedTargetId = await page.evaluate(() => document.querySelector('[data-blog-target="scheduling"]')?.id || "");
      expect(schedTargetId).toBe("date-btn");
      const schedAnn = await annotateBlogStep(page, "scheduling");
      expect(schedAnn.count).toBe(1);

      await prepareBlogStep(page, "excerpt");
      const excTargetId = await page.evaluate(() => document.querySelector('[data-blog-target="excerpt"]')?.id || "");
      expect(excTargetId).toBe("excerpt-btn");
      const excAnn = await annotateBlogStep(page, "excerpt");
      expect(excAnn.count).toBe(1);
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("blog featured-image, scheduling, and excerpt match classless WordPress 7.0 DataForm Post Summary DOM", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.route("https://example.test/wp-admin/post.php?post=428&action=edit", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: `
        <!doctype html>
        <html>
          <body style="margin:0;font-family:sans-serif;">
            <div id="wpadminbar" style="height:32px;"></div>
            <div id="adminmenu" style="width:160px;height:600px;float:left;"></div>
            <div class="interface-interface-skeleton">
              <button aria-label="Settings" aria-pressed="true" style="position:fixed;top:40px;right:120px;">Settings</button>
              <div class="editor-sidebar" style="position:fixed;top:80px;right:0;width:280px;height:700px;background:#fff;border-left:1px solid #ddd;padding:12px;">
                <div class="editor-sidebar__panel-tabs">
                  <button type="button">Post</button>
                </div>
                <div class="wp7-dataform-summary">
                  <div role="button" id="wp7-featured" style="width:240px;height:40px;border:1px dashed #2563eb;background:#fff;">Set featured image</div>
                  <div class="dataforms-layouts-panel__field" id="wp7-excerpt-field" style="padding:10px 0;">
                    <button type="button" id="wp7-excerpt-hidden-btn" style="opacity:0;width:24px;height:24px;"></button>
                    <div>Excerpt</div>
                    <div id="wp7-excerpt-val">(no excerpt)</div>
                  </div>
                  <div class="dataforms-layouts-panel__field" id="wp7-date-field" style="display:flex;justify-content:space-between;padding:8px 0;">
                    <span>Date</span>
                    <button type="button" id="wp7-date-hidden-btn" style="opacity:0;width:24px;height:24px;"></button>
                    <span class="dataforms-layouts-panel__field-control" id="wp7-date-val">Immediately</span>
                  </div>
                </div>
              </div>
            </div>
            <script>
              window.wp = {
                data: {
                  select: function (store) {
                    if (store === 'core/editor') return { getCurrentPostId: function () { return 428; } };
                    return null;
                  }
                }
              };
            </script>
          </body>
        </html>
      `,
        });
      });
      await page.goto("https://example.test/wp-admin/post.php?post=428&action=edit", { waitUntil: "domcontentloaded" });

      await prepareBlogStep(page, "featured-image");
      expect(await page.evaluate(() => document.querySelector('[data-blog-target="featured-image"]')?.id || "")).toBe("wp7-featured");
      expect((await annotateBlogStep(page, "featured-image")).count).toBe(1);

      await prepareBlogStep(page, "scheduling");
      expect(await page.evaluate(() => document.querySelector('[data-blog-target="scheduling"]')?.id || "")).toBe("wp7-date-val");
      expect((await annotateBlogStep(page, "scheduling")).count).toBe(1);

      await prepareBlogStep(page, "excerpt");
      expect(await page.evaluate(() => document.querySelector('[data-blog-target="excerpt"]')?.id || "")).toBe("wp7-excerpt-field");
      expect((await annotateBlogStep(page, "excerpt")).count).toBe(1);
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("media edit-image dismisses blocking tour popover and advances past a non-editable tile to a raster tile with Edit Image", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.route("https://example.test/wp-admin/upload.php?mode=grid", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: `
            <!doctype html>
            <html>
              <body style="margin:0;font-family:sans-serif;">
                <div id="wpadminbar" style="height:32px;"></div>
                <div id="adminmenu" style="width:160px;height:600px;float:left;"></div>
                <div id="tour-blocker" style="position:fixed;top:40px;left:160px;width:360px;height:220px;background:#fff;z-index:9000;border:1px solid #999;padding:16px;">
                  <div>STEP 1 OF 3</div>
                  <h3>Welcome, Ann!</h3>
                  <button type="button" onclick="document.getElementById('tour-blocker').style.display='none'">Skip tour</button>
                </div>
                <ul class="attachments" style="margin-left:180px;margin-top:60px;display:flex;gap:16px;list-style:none;">
                  <li class="attachment" id="tile-no-edit" style="width:120px;height:120px;background:#eee;cursor:pointer;">
                    <img src="https://example.test/uploads/logo.webp" width="120" height="120" />
                  </li>
                  <li class="attachment" id="tile-editable" style="width:120px;height:120px;background:#ddd;cursor:pointer;">
                    <img src="https://example.test/uploads/hero.jpg" width="120" height="120" />
                  </li>
                </ul>
                <div class="media-modal" style="display:none;position:fixed;inset:60px;background:#fff;z-index:8000;border:1px solid #ccc;padding:24px;">
                  <button type="button" class="media-modal-close" style="float:right;">Close</button>
                  <div id="modal-body"></div>
                </div>
                <script>
                  var modal = document.querySelector('.media-modal');
                  var body = document.getElementById('modal-body');
                  document.querySelector('.media-modal-close').addEventListener('click', function () {
                    modal.style.display = 'none';
                    body.innerHTML = '';
                  });
                  document.getElementById('tile-no-edit').addEventListener('click', function () {
                    body.innerHTML = '<div class="attachment-details">No image editor for this file</div>';
                    modal.style.display = 'block';
                  });
                  document.getElementById('tile-editable').addEventListener('click', function () {
                    body.innerHTML = '<div class="attachment-details"><button type="button" class="edit-attachment" style="padding:8px 16px;">Edit Image</button></div>';
                    modal.style.display = 'block';
                  });
                </script>
              </body>
            </html>
          `,
        });
      });

      await page.goto("https://example.test/wp-admin/upload.php?mode=grid", { waitUntil: "domcontentloaded" });
      await prepareMediaStep(page, "edit-image");
      const ann = await annotateMediaStep(page, "edit-image");
      expect(ann.count).toBe(1);
      expect(ann.labels[0]).toBe("Edit Image");
    } finally {
      await browser.close();
    }
  }, 30_000);
});
