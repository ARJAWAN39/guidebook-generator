import type { Page } from "playwright";

export interface AnnotationOptions {
  stepNumber?: number;
  highlightSelectors: string[];
  calloutText?: string;
  labels?: string[]; // Custom labels like ['Add New Button', 'Search Filter', 'Records Table']
}

/**
 * Injects non-destructive styles to completely hide and remove promotional banners,
 * review notices, upgrade nags, rating requests, and annoying overlays.
 */
export async function cleanAdminPageForScreenshot(
  page: Page,
  primarySelector?: string
): Promise<void> {
  await page.evaluate((selector) => {
    // 1. Inject comprehensive cleanup CSS
    let styleEl = document.getElementById("guidebook-cleaner-styles") as HTMLStyleElement;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "guidebook-cleaner-styles";
      styleEl.textContent = `
        .notice:not(.notice-error),
        .update-nag,
        .updated:not(#message),
        .is-dismissible,
        div[class*="notice-"]:not(.notice-error),
        div[class*="vamtam-notice"],
        div[class*="review-notice"],
        div[class*="upsell"],
        div[class*="promo"],
        div[class*="banner"]:not(.wp-header-banner),
        #wpbody-content > .notice:not(.notice-error),
        #wpbody-content > div[class*="notice"],
        .e-notice,
        .sv-wc-notice,
        .wmail-notice,
        .metform-notice,
        .metform-banner,
        .wpforms-notice,
        .yoast-notification,
        .yoast-alert,
        .components-guide,
        .components-modal__screen-overlay,
        .edit-post-welcome-guide,
        .elementor-template-library-template-remote,
        .dialog-widget:not(.elementor-panel):not([class*="navigator"]):not(#elementor-navigator):not(.elementor-navigator):not([aria-label*="Structure" i]):not([aria-label*="Navigator" i]),
        #wp-admin-bar-wp-logo,
        #wp-admin-bar-updates,
        #wp-admin-bar-comments {
          display: none !important;
          visibility: hidden !important;
          opacity: 0 !important;
          pointer-events: none !important;
        }
      `;
      document.head.appendChild(styleEl);
    }

    // 2. Dismiss or close modal dialogues
    document
      .querySelectorAll<HTMLElement>(
        [
          ".components-guide .components-modal__header button",
          ".components-modal__header button[aria-label*='Close' i]",
          ".components-modal__header button[aria-label*='Dismiss' i]",
          "button[aria-label='Close dialog']",
          "button[aria-label='Close']",
          ".notice-dismiss",
        ].join(",")
      )
      .forEach((button) => {
        try {
          button.click();
        } catch {
          // ignore
        }
      });

    // 3. Scroll primary target into center of viewport
    if (selector) {
      try {
        const el = document.querySelector(selector);
        if (el) {
          el.scrollIntoView({ behavior: "instant", block: "center" });
        }
      } catch {
        // ignore
      }
    }
  }, primarySelector).catch(() => undefined);
}

/**
 * Removes cleaner styles after screenshot capture.
 */
export async function restoreAdminPageAfterScreenshot(page: Page): Promise<void> {
  await page.evaluate(() => {
    const styleEl = document.getElementById("guidebook-cleaner-styles");
    if (styleEl) styleEl.remove();
  }).catch(() => undefined);
}

export interface VisualAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Injects sleek, designer-grade red bounding boxes and crisp circular numbered badges (1, 2, 3)
 * onto targeted DOM elements with collision avoidance and pixel-perfect viewport alignment.
 */
export async function injectVisualAnnotations(
  page: Page,
  options: AnnotationOptions
): Promise<VisualAnnotationResult> {
  const { highlightSelectors, labels } = options;
  if (!highlightSelectors || highlightSelectors.length === 0) return { count: 0, labels: [] };

  // Clean the DOM before calculating bounding boxes
  await cleanAdminPageForScreenshot(page, highlightSelectors[0]);

  return await page.evaluate(
    ({ selectors, customLabels }) => {
      // Remove any existing annotations
      const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
      for (let i = 0; i < existing.length; i++) {
        existing[i].remove();
      }

      let highlightedCount = 0;
      const renderedLabels: string[] = [];

      const disallowedTags = ["HTML", "BODY", "MAIN"];
      const disallowedIds = ["wpwrap", "wpbody", "wpbody-content", "wpcontent", "wpfooter"];

      // Collect valid visible elements
      const validEntries: Array<{ el: HTMLElement; selectorIndex: number }> = [];

      for (let selIdx = 0; selIdx < selectors.length; selIdx++) {
        const selector = selectors[selIdx];
        try {
          const elements = document.querySelectorAll(selector);
          for (let eIdx = 0; eIdx < elements.length; eIdx++) {
            const htmlEl = elements[eIdx] as HTMLElement;
            if (!htmlEl || disallowedTags.indexOf(htmlEl.tagName) !== -1 || disallowedIds.indexOf(htmlEl.id) !== -1) {
              continue;
            }

            const style = window.getComputedStyle(htmlEl);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
              continue;
            }

            const rect = htmlEl.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) {
              continue;
            }

            // Exclude huge full-page wrappers unless specifically targeted (like elementor panel or canvas)
            const isTargetedPanel = selector.indexOf("elementor") !== -1 || selector.indexOf("panel") !== -1 || selector.indexOf("iframe") !== -1;
            if (!isTargetedPanel && rect.width > window.innerWidth * 0.75 && rect.height > window.innerHeight * 0.55) {
              continue;
            }

            validEntries.push({ el: htmlEl, selectorIndex: selIdx });
            break; // Keep first visible match per selector
          }
        } catch {
          // Ignore invalid selector
        }
      }

      // Guarantee that an unlabelled screenshot is NEVER produced
      if (validEntries.length === 0) {
        const fallbacks = ["#elementor-panel", ".wrap", "#the-list", ".page-title-action", "#wpbody-content", "form", "table", "header"];
        for (let f = 0; f < fallbacks.length; f++) {
          const els = document.querySelectorAll(fallbacks[f]);
          for (let e = 0; e < els.length; e++) {
            const h = els[e] as HTMLElement;
            const r = h.getBoundingClientRect();
            const s = window.getComputedStyle(h);
            if (r.width > 40 && r.height > 20 && s.display !== "none" && s.visibility !== "hidden") {
              validEntries.push({ el: h, selectorIndex: 0 });
              break;
            }
          }
          if (validEntries.length > 0) break;
        }
      }

      // If primary element is offscreen, scroll it into view
      if (validEntries.length > 0) {
        const first = validEntries[0].el;
        const r = first.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) {
          first.scrollIntoView({ behavior: "instant", block: "center" });
        }
      }

      // Render fixed overlays with collision avoidance
      const maxToRender = Math.min(validEntries.length, 4);
      const placedBadges: Array<{ top: number; bottom: number; left: number; right: number }> = [];

      function getFontAwesomeSvg(label: string): string {
        const l = (label || "").toLowerCase();
        if (l.indexOf("widget") !== -1 || l.indexOf("add") !== -1 || l.indexOf("element") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM232 344l0-64-64 0c-13.3 0-24-10.7-24-24s10.7-24 24-24l64 0 0-64c0-13.3 10.7-24 24-24s24 10.7 24 24l0 64 64 0c13.3 0 24 10.7 24 24s-10.7 24-24 24l-64 0 0 64c0 13.3-10.7 24-24 24s-24-10.7-24-24z"/></svg>`;
        }
        if (l.indexOf("canvas") !== -1 || l.indexOf("content") !== -1 || l.indexOf("edit") !== -1 || l.indexOf("title") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M471.6 21.7c-21.9-21.9-57.3-21.9-79.2 0L362.3 51.7l97.9 97.9 30.1-30.1c21.9-21.9 21.9-57.3 0-79.2L471.6 21.7zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L437.7 172.3 339.7 74.3 172.4 241.7zM96 64C43 64 0 107 0 160L0 416c0 53 43 96 96 96l256 0c53 0 96-43 96-96l0-96c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 96c0 17.7-14.3 32-32 32L96 448c-17.7 0-32-14.3-32-32l0-256c0-17.7 14.3-32 32-32l96 0c17.7 0 32-14.3 32-32s-14.3-32-32-32L96 64z"/></svg>`;
        }
        if (l.indexOf("structure") !== -1 || l.indexOf("navigator") !== -1 || l.indexOf("menu") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M256 64c0-17.7 14.3-32 32-32l64 0c17.7 0 32 14.3 32 32l0 64c0 17.7-14.3 32-32 32l-64 0c-17.7 0-32-14.3-32-32l0-64zM240 0c-26.5 0-48 21.5-48 48l0 96c0 26.5 21.5 48 48 48l48 0 0 32-144 0c-26.5 0-48 21.5-48 48l0 32-16 0c-26.5 0-48 21.5-48 48l0 96c0 26.5 21.5 48 48 48l96 0c26.5 0 48-21.5 48-48l0-96c0-26.5-21.5-48-48-48l-16 0 0-32 128 0 0 32-16 0c-26.5 0-48 21.5-48 48l0 96c0 26.5 21.5 48 48 48l96 0c26.5 0 48-21.5 48-48l0-96c0-26.5-21.5-48-48-48l-16 0 0-32 128 0 0 32-16 0c-26.5 0-48 21.5-48 48l0 96c0 26.5 21.5 48 48 48l96 0c26.5 0 48-21.5 48-48l0-96c0-26.5-21.5-48-48-48l-16 0 0-32c0-26.5-21.5-48-48-48l-144 0 0-32 48 0c26.5 0 48-21.5 48-48l0-96c0-26.5-21.5-48-48-48l-96 0z"/></svg>`;
        }
        if (l.indexOf("publish") !== -1 || l.indexOf("update") !== -1 || l.indexOf("save") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M64 32C28.7 32 0 60.7 0 96L0 416c0 35.3 28.7 64 64 64l320 0c35.3 0 64-28.7 64-64l0-242.7c0-17-6.7-33.3-18.7-45.3L352 50.7C340 38.7 323.7 32 306.7 32L64 32zm0 96c0-17.7 14.3-32 32-32l192 0c17.7 0 32 14.3 32 32l0 64c0 17.7-14.3 32-32 32L96 224c-17.7 0-32-14.3-32-32l0-64zM224 288a64 64 0 1 1 0 128 64 64 0 1 1 0-128z"/></svg>`;
        }
        if (l.indexOf("responsive") !== -1 || l.indexOf("mobile") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M16 64C16 28.7 44.7 0 80 0L304 0c35.3 0 64 28.7 64 64l0 384c0 35.3-28.7 64-64 64L80 512c-35.3 0-64-28.7-64-64L16 64zM192 400a32 32 0 1 0 0 64 32 32 0 1 0 0-64zM64 64l0 288 256 0 0-288L64 64z"/></svg>`;
        }
        if (l.indexOf("history") !== -1 || l.indexOf("revision") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M256 0a256 256 0 1 1 0 512A256 256 0 1 1 256 0zM232 120l0 136c0 8 4 15.5 10.7 20l96 64c11 7.4 25.9 4.4 33.3-6.7s4.4-25.9-6.7-33.3L280 236.8l0-116.8c0-13.3-10.7-24-24-24s-24 10.7-24 24z"/></svg>`;
        }
        if (l.indexOf("search") !== -1 || l.indexOf("filter") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0S416 93.1 416 208zM208 352a144 144 0 1 0 0-288 144 144 0 1 0 0 288z"/></svg>`;
        }
        if (l.indexOf("image") !== -1 || l.indexOf("media") !== -1 || l.indexOf("photo") !== -1) {
          return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M448 80c8.8 0 16 7.2 16 16l0 320c0 8.8-7.2 16-16 16L64 432c-8.8 0-16-7.2-16-16L48 96c0-8.8 7.2-16 16-16l384 0zM64 32C28.7 32 0 60.7 0 96L0 416c0 35.3 28.7 64 64 64l384 0c35.3 0 64-28.7 64-64l0-320c0-35.3-28.7-64-64-64L64 32zm80 192a48 48 0 1 0 0-96 48 48 0 1 0 0 96zm224 160l-96-128-64 80-32-40-64 88 256 0z"/></svg>`;
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="width:12px;height:12px;margin-right:5px;fill:#ffffff;flex-shrink:0;"><path d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zm0-352a96 96 0 1 1 0 192 96 96 0 1 1 0-192z"/></svg>`;
      }

      for (let renderIdx = 0; renderIdx < maxToRender; renderIdx++) {
        const entry = validEntries[renderIdx];
        const el = entry.el;
        const selectorIndex = entry.selectorIndex;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        let labelText = "Action Area";
        if (customLabels && customLabels[selectorIndex]) {
          labelText = customLabels[selectorIndex];
        } else {
          const id = (el.id || "").toLowerCase();
          const cls = (el.className || "").toLowerCase();
          const aria = (el.getAttribute("aria-label") || "").toLowerCase();
          const text = (el.innerText || "").trim().replace(/\s+/g, " ");

          if (id === "wp-admin-bar-site-name" || id.indexOf("site-name") !== -1) labelText = "TMS Plus / Visit Site";
          else if (id === "wp-admin-bar-elementor_edit" || id.indexOf("elementor_edit") !== -1 || (cls.indexOf("elementor") !== -1 && cls.indexOf("edit") !== -1)) labelText = "Edit with Elementor";
          else if (id.indexOf("elementor-panel-elements-search") !== -1) labelText = "Search Widgets";
          else if (aria.indexOf("structure") !== -1 || id.indexOf("elementor-navigator") !== -1 || cls.indexOf("elementor-navigator") !== -1) labelText = el.tagName === "BUTTON" ? "Structure Toggle Button" : "Structure Hierarchy Window";
          else if (aria.indexOf("settings") !== -1 || id.indexOf("elementor-panel-footer-settings") !== -1) labelText = el.tagName === "BUTTON" ? "Page Settings Icon" : "Page Settings Panel";
          else if (aria.indexOf("responsive") !== -1 || aria.indexOf("mobile") !== -1 || id.indexOf("elementor-panel-footer-responsive") !== -1 || cls.indexOf("elementor-responsive-switcher") !== -1) labelText = "Device Switcher (Mobile/Tablet)";
          else if (id.indexOf("elementor-panel-elements") !== -1 || cls.indexOf("elementor-panel-category") !== -1 || (id === "elementor-panel" && cls.indexOf("elementor-panel") !== -1)) labelText = "Widget Library";
          else if (id.indexOf("elementor-preview") !== -1 || cls.indexOf("elementor-editor-active") !== -1) labelText = "Visual Canvas";
          else if (id.indexOf("elementor-panel-saver-button-publish") !== -1 || id.indexOf("elementor-panel-footer-saver-publish") !== -1 || (cls.indexOf("elementor-button") !== -1 && cls.indexOf("success") !== -1) || (el.tagName === "BUTTON" && text.toLowerCase().indexOf("publish") !== -1)) labelText = "Publish / Update";
          else if (id.indexOf("elementor-panel-footer-history") !== -1 || cls.indexOf("elementor-panel-footer-history") !== -1) labelText = "Revision History";
          else if (cls.indexOf("elementor-tab-control-content") !== -1) labelText = "Content Tab";
          else if (cls.indexOf("elementor-tab-control-style") !== -1) labelText = "Style Tab";
          else if (cls.indexOf("elementor-tab-control-advanced") !== -1) labelText = "Advanced Settings";
          else if (cls.indexOf("page-title-action") !== -1 || id.indexOf("add-new") !== -1) labelText = "Add New";
          else if (id.indexOf("search") !== -1 || cls.indexOf("search") !== -1) labelText = "Search & Filter";
          else if (id === "title" || id.indexOf("post-title") !== -1) labelText = "Title Field";
          else if (id.indexOf("publish") !== -1 || cls.indexOf("publish") !== -1) labelText = "Publish / Update";
          else if (id === "the-list" || cls.indexOf("wp-list-table") !== -1) labelText = "Records Table";
          else if (id.indexOf("menu-to-edit") !== -1) labelText = "Menu Structure";
          else if (id.indexOf("save_menu") !== -1) labelText = "Save Menu";
          else if (id === "adminmenu") labelText = "Navigation Sidebar";
          else if (id === "wpadminbar") labelText = "Admin Toolbar";
          else if (id.indexOf("login") !== -1) labelText = "Login";
          else if (cls.indexOf("acf-field") !== -1) labelText = "Custom Fields (ACF)";
          else if (id.indexOf("postimage") !== -1 || id.indexOf("featured-image") !== -1) labelText = "Featured Image";
          else if (id.indexOf("drag-drop") !== -1 || cls.indexOf("upload") !== -1) labelText = "Upload Area";
          else if (id.indexOf("filter") !== -1 || cls.indexOf("filter") !== -1) labelText = "Filters";
          else if (text.length > 0 && text.length <= 22 && text.indexOf("\n") === -1) labelText = text;
        }

        labelText = labelText.length > 24 ? `${labelText.slice(0, 22).trim()}...` : labelText;
        const iconSvg = getFontAwesomeSvg(labelText);

        // 1. Precision 2.5px outline box
        const box = document.createElement("div");
        box.className = "guidebook-annotation-box";
        box.style.position = "fixed";
        box.style.top = `${Math.round(rect.top - 2)}px`;
        box.style.left = `${Math.round(rect.left - 2)}px`;
        box.style.width = `${Math.round(rect.width + 4)}px`;
        box.style.height = `${Math.round(rect.height + 4)}px`;
        box.style.border = "2.5px solid #e11d48";
        box.style.borderRadius = "6px";
        box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
        box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
        box.style.pointerEvents = "none";
        box.style.zIndex = "999999";
        document.body.appendChild(box);

        // 2. Position prominent circular numbered badge at top-left corner of highlighted box
        const badgeSize = 32;
        let badgeTop = Math.round(rect.top - 14);
        let badgeLeft = Math.round(rect.left - 14);

        // Clamp to screen bounds
        if (badgeTop < 6) {
          badgeTop = Math.round(rect.top + 6);
        }
        if (badgeLeft < 6) {
          badgeLeft = Math.round(rect.left + 6);
        }
        if (badgeTop + badgeSize > window.innerHeight - 8) {
          badgeTop = window.innerHeight - badgeSize - 8;
        }
        if (badgeLeft + badgeSize > window.innerWidth - 8) {
          badgeLeft = window.innerWidth - badgeSize - 8;
        }

        // Collision detection with previously placed badges
        for (const pb of placedBadges) {
          const overlapsX = badgeLeft < pb.right && badgeLeft + badgeSize > pb.left;
          const overlapsY = badgeTop < pb.bottom && badgeTop + badgeSize > pb.top;
          if (overlapsX && overlapsY) {
            badgeLeft = pb.right + 4;
            if (badgeLeft + badgeSize > window.innerWidth - 10) {
              badgeLeft = Math.max(6, pb.left - badgeSize - 4);
              badgeTop = pb.bottom + 4;
            }
          }
        }

        placedBadges.push({
          top: badgeTop,
          bottom: badgeTop + badgeSize,
          left: badgeLeft,
          right: badgeLeft + badgeSize,
        });

        // 3. Bold, high-contrast circular number badge (1, 2, 3, etc.)
        const badge = document.createElement("div");
        badge.className = "guidebook-annotation-badge";
        badge.style.position = "fixed";
        badge.style.top = `${badgeTop}px`;
        badge.style.left = `${badgeLeft}px`;
        badge.style.width = `${badgeSize}px`;
        badge.style.height = `${badgeSize}px`;
        badge.style.backgroundColor = "#e11d48";
        badge.style.color = "#ffffff";
        badge.style.fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
        badge.style.fontSize = "16px";
        badge.style.fontWeight = "800";
        badge.style.lineHeight = `${badgeSize}px`;
        badge.style.textAlign = "center";
        badge.style.borderRadius = "50%";
        badge.style.boxShadow = "0 0 0 2.5px #ffffff, 0 3px 10px rgba(0, 0, 0, 0.45)";
        badge.style.pointerEvents = "none";
        badge.style.zIndex = "1000000";
        badge.style.display = "flex";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "center";
        badge.textContent = `${renderIdx + 1}`;

        document.body.appendChild(badge);
        highlightedCount++;
        renderedLabels.push(labelText);
      }

      return { count: highlightedCount, labels: renderedLabels };
    },
    { selectors: highlightSelectors, customLabels: labels }
  );
}

export async function clearVisualAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge").forEach((el) => el.remove());
  }).catch(() => undefined);
}
