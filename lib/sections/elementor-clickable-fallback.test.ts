import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { annotateEl5Step, prepareEl5Step } from "./section-3-elementor-5";
import { annotateEl4Step, prepareEl4Step } from "./section-3-elementor-4";

function buildMockEditorHtml(iframeBody: string, extraTopHtml = ""): string {
  const escaped = iframeBody.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `
    <!doctype html>
    <html>
      <head>
        <style>
          body { margin: 0; display: flex; height: 800px; font-family: sans-serif; }
          #elementor-panel { width: 300px; height: 800px; background: #fff; border-right: 1px solid #ddd; padding: 12px; box-sizing: border-box; }
          #elementor-preview-iframe { flex: 1; height: 800px; border: 0; }
        </style>
      </head>
      <body>
        <div id="elementor-panel">
          <div id="elementor-panel-header-title">Elements</div>
          <div id="elementor-controls">
            <input id="elementor-panel-elements-search-input" placeholder="Search Widget..." />
          </div>
        </div>
        <iframe id="elementor-preview-iframe" srcdoc="${escaped}"></iframe>
        ${extraTopHtml}
      </body>
    </html>
  `;
}

describe("ERR-021: Elementor clickable multi-section fallback (el5 & el4)", () => {
  it("el5 skips desktop-hidden and unclickable sections, moves to clickable CTA section, and refuses to annotate when none is clickable", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.setContent(
        buildMockEditorHtml(`
          <style>
            body { margin: 0; font-family: sans-serif; }
            .sec { padding: 40px; min-height: 220px; }
            .elementor-hidden-desktop { opacity: 0.35; background: #555; }
            a.elementor-button-link { display: inline-block; padding: 14px 28px; background: #111; color: #fff; text-decoration: none; }
          </style>
          <div class="elementor-edit-area-active" data-elementor-type="wp-page" data-elementor-id="10">
            <section class="sec elementor-hidden-desktop" data-element_type="container" data-id="sec-hidden">
              <div data-element_type="widget" data-widget_type="button.default" data-id="btn-hidden">
                <a class="elementor-button-link elementor-button" href="https://example.test/learn">
                  <span class="elementor-button-text">LEARN MORE</span>
                </a>
              </div>
            </section>
            <section class="sec" data-element_type="container" data-id="sec-dead">
              <div data-element_type="widget" data-widget_type="button.default" data-id="btn-dead">
                <a class="elementor-button-link elementor-button" href="https://example.test/quote">
                  <span class="elementor-button-text">GET A QUOTE</span>
                </a>
              </div>
            </section>
            <section class="sec" data-element_type="container" data-id="sec-good">
              <div data-element_type="widget" data-widget_type="button.default" data-id="btn-good">
                <a class="elementor-button-link elementor-button" href="https://example.test/book" id="good-cta">
                  <span class="elementor-button-text">BOOK NOW</span>
                </a>
              </div>
            </section>
          </div>
          <script>
            // Real Elementor preview prevents link navigation on canvas clicks
            document.addEventListener('click', function (e) {
              if (e.target && e.target.closest && e.target.closest('a')) e.preventDefault();
            });
            document.getElementById('good-cta').addEventListener('click', function (e) {
              e.preventDefault();
              var w = this.closest('[data-id]');
              w.classList.add('elementor-element-editable');
              var pDoc = window.parent.document;
              pDoc.getElementById('elementor-panel-header-title').innerText = 'Edit Button';
              pDoc.getElementById('elementor-controls').innerHTML =
                '<div class="elementor-control"><label class="elementor-control-title">Text</label><input data-setting="text" value="BOOK NOW" style="width:200px;height:28px;" /></div>' +
                '<div class="elementor-control"><label class="elementor-control-title">Link</label><input data-setting="url" value="https://example.test/book" style="width:200px;height:28px;" /></div>';
            });
          </script>
        `),
      );

      await prepareEl5Step(page, "select-button");
      const ann = await annotateEl5Step(page, "select-button");
      expect(ann.count).toBe(1);
      expect(ann.labels[0]).toBe("BOOK NOW");

      const panelTitle = await page.locator("#elementor-panel-header-title").innerText();
      expect(panelTitle).toBe("Edit Button");

      // Now verify fail-closed: when NO button opens an Edit panel, prepare throws & annotate refuses to box
      await page.setContent(
        buildMockEditorHtml(`
          <div class="elementor-edit-area-active" data-elementor-type="wp-page" data-elementor-id="11">
            <section style="padding:40px;" data-element_type="container" data-id="sec-dead-only">
              <div data-element_type="widget" data-widget_type="button.default" data-id="btn-dead-only">
                <a class="elementor-button-link elementor-button" href="#dead" style="display:inline-block;padding:14px 28px;">
                  <span class="elementor-button-text">LEARN MORE</span>
                </a>
              </div>
            </section>
          </div>
        `),
      );

      await expect(prepareEl5Step(page, "select-button")).rejects.toThrow(/could not find any clickable\/editable CTA button/i);
      const refused = await annotateEl5Step(page, "select-button");
      expect(refused.count).toBe(0);
    } finally {
      await browser.close();
    }
  }, 45_000);

  it("el4 skips unclickable first image section, selects clickable image in next section, and 5.3 does not click behind an open Media Modal", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const svgImg =
        "data:image/svg+xml," +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="#2563eb"/></svg>');

      await page.setContent(
        buildMockEditorHtml(
          `
            <style>body { margin: 0; }</style>
            <div class="elementor-edit-area-active" data-elementor-type="wp-page" data-elementor-id="12">
              <section style="padding:20px;" data-element_type="container" data-id="sec-img-dead">
                <div class="elementor-widget-image" data-element_type="widget" data-widget_type="image.default" data-id="img-dead">
                  <img src="${svgImg}" width="320" height="180" />
                </div>
              </section>
              <section style="padding:20px;margin-top:40px;" data-element_type="container" data-id="sec-img-good">
                <div class="elementor-widget-image" data-element_type="widget" data-widget_type="image.default" data-id="img-good">
                  <img id="good-img" src="${svgImg}" width="300" height="160" />
                </div>
              </section>
            </div>
            <script>
              document.getElementById('good-img').addEventListener('click', function () {
                var w = this.closest('[data-id]');
                w.classList.add('elementor-element-editable');
                var pDoc = window.parent.document;
                pDoc.getElementById('elementor-panel-header-title').innerText = 'Edit Image';
                pDoc.getElementById('elementor-controls').innerHTML =
                  '<button class="elementor-control-media__preview" type="button">Choose Image</button>';
              });
            </script>
          `,
          `
            <div class="media-modal" style="display:none;position:fixed;inset:40px;background:#fff;z-index:50000;border:1px solid #ccc;padding:20px;">
              <div class="attachments-wrapper">
                <ul class="attachments">
                  <li class="attachment" data-id="att-1" style="width:100px;height:100px;list-style:none;" onclick="this.classList.add('selected'); document.querySelector('.media-button-select').disabled = false;">
                    <img src="${svgImg}" width="90" height="90" />
                  </li>
                </ul>
              </div>
              <button class="media-button-select" disabled style="margin-top:16px;padding:8px 16px;">Select</button>
            </div>
          `,
        ),
      );

      await prepareEl4Step(page, "select-image");
      const ann1 = await annotateEl4Step(page, "select-image");
      expect(ann1.count).toBe(1);
      const panelTitle = await page.locator("#elementor-panel-header-title").innerText();
      expect(panelTitle).toBe("Edit Image");

      // Simulate 5.2 having left the Media Library modal open before entering 5.3 (pick-image)
      await page.evaluate(() => {
        const m = document.querySelector(".media-modal") as HTMLElement;
        m.style.display = "block";
        (window as unknown as { __backdropClicked?: boolean }).__backdropClicked = false;
        m.addEventListener("click", (e) => {
          if (e.target === m) (window as unknown as { __backdropClicked?: boolean }).__backdropClicked = true;
        });
      });

      await prepareEl4Step(page, "pick-image");
      const ann3 = await annotateEl4Step(page, "pick-image");
      expect(ann3.count).toBe(1);
      expect(ann3.labels[0]).toBe("Select Button");
      const state53 = await page.evaluate(() => ({
        backdropClicked: Boolean((window as unknown as { __backdropClicked?: boolean }).__backdropClicked),
        selectedCount: document.querySelectorAll("li.attachment.selected").length,
        selectEnabled: !(document.querySelector(".media-button-select") as HTMLButtonElement).disabled,
      }));
      expect(state53.backdropClicked).toBe(false);
      expect(state53.selectedCount).toBe(1);
      expect(state53.selectEnabled).toBe(true);
    } finally {
      await browser.close();
    }
  }, 45_000);
});
