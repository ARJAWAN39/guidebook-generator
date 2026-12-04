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
        .dialog-type-lightbox:not(#elementor-navigator):not(.elementor-navigator):not([aria-label*="Structure" i]):not([aria-label*="Navigator" i]),
        .dialog-widget-mask,
        .dialog-lightbox-widget-overlay,
        #wp-admin-bar-wp-logo,
        #wp-admin-bar-updates,
        #wp-admin-bar-comments,
        #wpmet-stories,
        #e-dashboard-overview {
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
          ".dialog-widget-content .dialog-close-button",
          ".dialog-widget-content button.dialog-close-button",
          ".dialog-widget-content .e-dialog-close-button",
          ".dialog-widget-content .dialog-buttons-wrapper button",
          ".elementor-templates-modal__header__close",
          "#elementor-notice-bar .elementor-notice-bar__close",
          ".elementor-guide-modal button[aria-label*='Close' i]",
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
          if (!button.closest("#elementor-navigator") && !button.closest(".elementor-navigator")) {
            button.click();
          }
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
 * Injects sleek, designer-grade red bounding boxes and straight pointer
 * arrows onto targeted DOM elements with collision avoidance and
 * pixel-perfect viewport alignment.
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
        // Dashboard essentials always resolve: WP markup varies by version,
        // so try known aliases before giving up on sidebar/toolbar.
        const selLow = selector.toLowerCase();
        let trySelectors: string[] = [selector];
        if (selLow.indexOf("adminmenu") !== -1) {
          trySelectors = [selector, "#adminmenu", "#adminmenuwrap", "#adminmenumain"];
        } else if (selLow.indexOf("wpadminbar") !== -1 || selLow.indexOf("wp-toolbar") !== -1 || selLow.indexOf("admin-toolbar") !== -1 || selLow.indexOf("top admin") !== -1) {
          trySelectors = [selector, "#wpadminbar", "#wp-toolbar"];
        }
        try {
          let matched = false;
          for (let t = 0; t < trySelectors.length && !matched; t++) {
            const elements = document.querySelectorAll(trySelectors[t]);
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

              // Exclude huge full-page wrappers unless specifically targeted (like elementor panel or canvas).
              // Dashboard sidebar + top toolbar are always intentional targets, never wrappers.
              const isTargetedPanel = selector.indexOf("elementor") !== -1 || selector.indexOf("panel") !== -1 || selector.indexOf("iframe") !== -1 || selLow.indexOf("adminmenu") !== -1 || selLow.indexOf("wpadminbar") !== -1 || selLow.indexOf("wp-toolbar") !== -1 || selLow.indexOf("adminmenuwrap") !== -1;
              if (!isTargetedPanel && rect.width > window.innerWidth * 0.75 && rect.height > window.innerHeight * 0.55) {
                continue;
              }

              validEntries.push({ el: htmlEl, selectorIndex: selIdx });
              matched = true;
              break; // Keep first visible match per selector
            }
          }
        } catch {
          // Ignore invalid selector
        }
      }

      // Dashboard pair guarantee: when the plan asks for sidebar + toolbar,
      // both boxes must render even if the live DOM hides one (folded menu,
      // collapsed bar, timing). Fall back to standard WP geometry so the
      // guidebook never shows only one of the two.
      for (let selIdx = 0; selIdx < selectors.length; selIdx++) {
        // Inlined (no const arrow helpers: tsx __name-wraps them and they
        // throw inside page.evaluate).
        const selLow = selectors[selIdx].toLowerCase();
        const wantSidebar = selLow.indexOf("adminmenu") !== -1;
        const wantToolbar = selLow.indexOf("wpadminbar") !== -1 || selLow.indexOf("wp-toolbar") !== -1 || selLow.indexOf("admin-toolbar") !== -1;
        if (!wantSidebar && !wantToolbar) continue;
        const already = validEntries.some((e) => e.selectorIndex === selIdx);
        if (already) continue;
        const ghost = document.createElement("div");
        ghost.setAttribute("data-guidebook-ghost", wantSidebar ? "sidebar" : "toolbar");
        ghost.style.position = "fixed";
        ghost.style.pointerEvents = "none";
        ghost.style.opacity = "0";
        ghost.style.zIndex = "-1";
        if (wantSidebar) {
          ghost.style.top = "32px";
          ghost.style.left = "0px";
          ghost.style.width = "160px";
          ghost.style.height = `${Math.max(200, window.innerHeight - 32)}px`;
        } else {
          ghost.style.top = "0px";
          ghost.style.left = "0px";
          ghost.style.width = `${window.innerWidth}px`;
          ghost.style.height = "32px";
        }
        document.body.appendChild(ghost);
        validEntries.push({ el: ghost, selectorIndex: selIdx });
      }
      validEntries.sort((a, b) => a.selectorIndex - b.selectorIndex);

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
      // Boxes of everything about to be highlighted, so badges can steer
      // clear of sibling controls as well as each other.
      const boxRects: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      for (let bi = 0; bi < validEntries.length; bi++) {
        const br = validEntries[bi].el.getBoundingClientRect();
        boxRects.push({ left: br.left, top: br.top, right: br.right, bottom: br.bottom });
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

          if (id === "wp-admin-bar-site-name" || id.indexOf("site-name") !== -1) { const siteNameEl = el.querySelector('a') || el; const siteText = (siteNameEl.textContent || "").trim().replace(/\s+/g, " "); labelText = siteText ? `${siteText.slice(0, 18)} / Visit Site` : "Site Name / Visit Site"; }
          else if (id === "wp-admin-bar-elementor_edit" || id.indexOf("elementor_edit") !== -1 || (cls.indexOf("elementor") !== -1 && cls.indexOf("edit") !== -1)) labelText = "Edit with Elementor";
          else if (id.indexOf("elementor-panel-elements-search") !== -1) labelText = "Search Widgets";
          else if (aria.indexOf("structure") !== -1 || id.indexOf("elementor-navigator") !== -1 || cls.indexOf("elementor-navigator") !== -1) labelText = el.tagName === "BUTTON" ? "Structure Toggle Button" : "Structure Hierarchy Window";
          else if (aria.indexOf("settings") !== -1 || id.indexOf("elementor-panel-footer-settings") !== -1) labelText = el.tagName === "BUTTON" ? "Page Settings Icon" : "Page Settings Panel";
          else if (aria.indexOf("responsive") !== -1 || aria.indexOf("mobile") !== -1 || id.indexOf("elementor-panel-footer-responsive") !== -1 || cls.indexOf("elementor-responsive-switcher") !== -1) labelText = "Device Switcher (Mobile/Tablet)";
          else if (id.indexOf("elementor-panel-elements") !== -1 || cls.indexOf("elementor-panel-category") !== -1 || (id === "elementor-panel" && cls.indexOf("elementor-panel") !== -1)) labelText = "Widget Library";
          else if (id.indexOf("elementor-preview") !== -1 || cls.indexOf("elementor-editor-active") !== -1) labelText = "Visual Canvas";
          else if (id.indexOf("elementor-panel-elements-search") !== -1 || (cls.indexOf("elementor") !== -1 && id.indexOf("search") !== -1)) labelText = "Search Widgets";
          else if (id.indexOf("elementor-controls") !== -1 || cls.indexOf("elementor-controls") !== -1) labelText = "Inspector Controls";
          else if ((cls.indexOf("elementor-tab-content") !== -1 || cls.indexOf("elementor-section-wrap") !== -1) && !labelText) labelText = "Widget Settings Panel";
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

        // 1. Precision 2.5px outline box. Clamp it inside the viewport so
        // full-width/full-height targets (the admin bar, Elementor canvas)
        // still show four visible edges instead of a single clipped line.
        let boxLeft = Math.round(rect.left - 2);
        let boxTop = Math.round(rect.top - 2);
        let boxWidth = Math.round(rect.width + 4);
        let boxHeight = Math.round(rect.height + 4);
        if (boxLeft < 2) {
          boxWidth -= 2 - boxLeft;
          boxLeft = 2;
        }
        if (boxTop < 2) {
          boxHeight -= 2 - boxTop;
          boxTop = 2;
        }
        if (boxLeft + boxWidth > window.innerWidth - 2) boxWidth = window.innerWidth - 2 - boxLeft;
        if (boxTop + boxHeight > window.innerHeight - 2) boxHeight = window.innerHeight - 2 - boxTop;
        if (boxWidth <= 0 || boxHeight <= 0) continue;
        const box = document.createElement("div");
        box.className = "guidebook-annotation-box";
        box.style.position = "fixed";
        box.style.top = `${boxTop}px`;
        box.style.left = `${boxLeft}px`;
        box.style.width = `${boxWidth}px`;
        box.style.height = `${boxHeight}px`;
        box.style.border = "2.5px solid #e11d48";
        box.style.borderRadius = "6px";
        box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
        box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
        box.style.pointerEvents = "none";
        box.style.zIndex = "999999";
        document.body.appendChild(box);

        // 2. Straight pointer arrow placed OUTSIDE every highlighted box on
        // the roomiest side, so it never covers readable text and never
        // leaves the viewport. Falls back to a clamped arrow only when fully
        // boxed in.
        // (Inline logic only here — named helpers inside evaluate callbacks
        // get __name-wrapped and throw in the browser.)
        const arrowLen = 100;
        const arrowThick = 28;
        const gap = 10;
        const margin = 6;
        const pad = 3;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let badgeLeft = -1;
        let badgeTop = -1;
        let chosenDir = -1;
        // [baseLeft, baseTop, slideMode]: 0 = slide vertically, 1 = slide
        // horizontally, 2 = slide diagonally. Sides first (nearest the box),
        // then corners, so the arrow stays glued to its box when possible.
        // Arrow direction per base: 0 = pointing right, 1 = left, 2 = down,
        // 3 = up. Corner bases use horizontal arrows toward the box.
        const bases: Array<[number, number, number]> = [
          [Math.round(rect.left - arrowLen - gap), Math.round(rect.top), 0],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top), 0],
          [Math.round(rect.left), Math.round(rect.top - arrowLen - gap), 1],
          [Math.round(rect.left), Math.round(rect.top + rect.height + gap), 1],
          [Math.round(rect.left - arrowLen - gap), Math.round(rect.top - arrowThick - gap), 2],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top - arrowThick - gap), 2],
          [Math.round(rect.left - arrowLen - gap), Math.round(rect.top + rect.height + gap), 2],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top + rect.height + gap), 2],
        ];
        const baseDirs = [0, 1, 2, 3, 0, 1, 0, 1];
        // Full-width targets (admin bar, wide tables) have no usable side
        // room. Offer below-center bases before the edge-hugging defaults so
        // the arrow lands in open page space instead of over the sidebar.
        if (rect.width > vw * 0.6) {
          bases.splice(
            3,
            0,
            [Math.round(vw * 0.75), Math.round(rect.top + rect.height + gap), 1],
            [Math.round(vw * 0.5), Math.round(rect.top + rect.height + gap), 1],
          );
          baseDirs.splice(3, 0, 3, 3);
        }
        // Keep arrow glued to its box (max ~36px slide, ~40px detach).
        // Larger drifts detach the arrow from its red box (e.g. admin-bar
        // arrow ending up hundreds of px down the page), which is worse
        // than a tight overlap. Two passes: strict 3-point text check
        // first, then lenient tip-only check. Near beats far.
        const slideOffsets: number[] = [0, 12, -12, 24, -24, 36, -36];
        const maxDetach = 40;
        for (let pass = 0; pass < 2 && badgeLeft < 0; pass++) {
          const strict = pass === 0;
          for (let bi2 = 0; bi2 < bases.length && badgeLeft < 0; bi2++) {
            const slideMode = bases[bi2][2];
            const dir = baseDirs[bi2];
            const aw = dir <= 1 ? arrowLen : arrowThick;
            const ah = dir <= 1 ? arrowThick : arrowLen;
            for (let si = 0; si < slideOffsets.length && badgeLeft < 0; si++) {
              const off = slideOffsets[si];
              const candLeft = slideMode === 0 ? bases[bi2][0] : bases[bi2][0] + off;
              const candTop = slideMode === 1 ? bases[bi2][1] : bases[bi2][1] + off;
            if (
              candLeft < margin ||
              candTop < margin ||
              candLeft + aw > vw - margin ||
              candTop + ah > vh - margin
            ) {
              continue;
            }
            // Keep arrows for below-bar elements (like #adminmenu at top=32) below #wpadminbar
            if (rect.top >= 28 && candTop < 38 && document.getElementById("wpadminbar")) {
              continue;
            }
            // Proximity guard: reject candidates detached from their own box.
            const dx = Math.max(rect.left - (candLeft + aw), candLeft - (rect.left + rect.width), 0);
            const dy = Math.max(rect.top - (candTop + ah), candTop - (rect.top + rect.height), 0);
            if (dx > maxDetach || dy > maxDetach || Math.sqrt(dx * dx + dy * dy) > maxDetach) {
              continue;
            }
            let blocked = false;
            for (let qi = 0; qi < boxRects.length && !blocked; qi++) {
              const b = boxRects[qi];
              if (
                candLeft < b.right + pad &&
                candLeft + aw > b.left - pad &&
                candTop < b.bottom + pad &&
                candTop + ah > b.top - pad
              ) {
                blocked = true;
              }
            }
            for (let pi = 0; pi < placedBadges.length && !blocked; pi++) {
              const pb = placedBadges[pi];
              if (
                candLeft < pb.right &&
                candLeft + aw > pb.left &&
                candTop < pb.bottom &&
                candTop + ah > pb.top
              ) {
                blocked = true;
              }
            }
            // Text awareness: strict pass needs tip, shaft-mid and tail of
            // the arrow on text-free elements; lenient pass needs only the
            // tip clear. Our overlays are pointer-events:none so they never
            // match.
            if (!blocked) {
              let tipX = candLeft;
              let tipY = candTop;
              let midX = candLeft;
              let midY = candTop;
              let tailX = candLeft;
              let tailY = candTop;
              if (dir === 0) {
                tipX = candLeft + aw - 2; tipY = candTop + 14;
                midX = candLeft + aw / 2; midY = candTop + 14;
                tailX = candLeft + 4; tailY = candTop + 14;
              } else if (dir === 1) {
                tipX = candLeft + 2; tipY = candTop + 14;
                midX = candLeft + aw / 2; midY = candTop + 14;
                tailX = candLeft + aw - 4; tailY = candTop + 14;
              } else if (dir === 2) {
                tipX = candLeft + 14; tipY = candTop + ah - 2;
                midX = candLeft + 14; midY = candTop + ah / 2;
                tailX = candLeft + 14; tailY = candTop + 4;
              } else {
                tipX = candLeft + 14; tipY = candTop + 2;
                midX = candLeft + 14; midY = candTop + ah / 2;
                tailX = candLeft + 14; tailY = candTop + ah - 4;
              }
              const spots: Array<[number, number]> = strict
                ? [[tipX, tipY], [midX, midY], [tailX, tailY]]
                : [[tipX, tipY]];
              for (let ei = 0; ei < spots.length && !blocked; ei++) {
                const hit = document.elementFromPoint(spots[ei][0], spots[ei][1]);
                if (hit) {
                  const tag = hit.tagName;
                  if (/^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|VIDEO|CANVAS|IFRAME)$/.test(tag)) {
                    blocked = true;
                  } else {
                    // Block only when the point actually lands on a text
                    // glyph. Checking the hit element's direct childNodes is
                    // too coarse: a full-width H1 wraps the whole header, so
                    // an arrow in empty header space looked like it covered
                    // the "Dashboard" word. Range rects give real glyph boxes.
                    const walker = document.createTreeWalker(hit, NodeFilter.SHOW_TEXT);
                    let tn = walker.nextNode();
                    while (tn && !blocked) {
                      const value = tn.textContent || "";
                      if (value.replace(/\s+/g, "")) {
                        const range = document.createRange();
                        range.selectNodeContents(tn);
                        const rects = range.getClientRects();
                        for (let ri = 0; ri < rects.length; ri++) {
                          const rr = rects[ri];
                          if (
                            spots[ei][0] >= rr.left - 1 &&
                            spots[ei][0] <= rr.right + 1 &&
                            spots[ei][1] >= rr.top - 1 &&
                            spots[ei][1] <= rr.bottom + 1
                          ) {
                            blocked = true;
                            break;
                          }
                        }
                      }
                      tn = walker.nextNode();
                    }
                  }
                }
              }
            }
            if (!blocked) {
              badgeLeft = candLeft;
              badgeTop = candTop;
              chosenDir = dir;
            }
            }
          }
        }
        // Fallback: clamped arrow on the right side pointing left. May
        // overlap the box when fully boxed in, but never leaves viewport.
        let arrowW = arrowLen;
        let arrowH = arrowThick;
        if (badgeLeft < 0) {
          chosenDir = 1;
          badgeLeft = Math.max(margin, Math.min(Math.round(rect.right + 4), vw - margin - arrowLen));
          badgeTop = Math.max(margin, Math.min(Math.round(rect.top), vh - margin - arrowThick));
        } else {
          arrowW = chosenDir <= 1 ? arrowLen : arrowThick;
          arrowH = chosenDir <= 1 ? arrowThick : arrowLen;
        }

        placedBadges.push({
          top: badgeTop,
          bottom: badgeTop + arrowH,
          left: badgeLeft,
          right: badgeLeft + arrowW,
        });

        // Straight pointer arrow, no numbered badge: red shaft with white
        // casing and arrowhead toward the box. Flat statements only: no
        // helper functions inside evaluate callbacks.
        {
          const ac = "#e11d48";
          const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
          const close = "</svg>";
          let arrow = "";
          if (chosenDir === 0) {
            arrow = open + "left:" + badgeLeft + "px;top:" + badgeTop + 'px;width:100px;height:28px;">'
              + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else if (chosenDir === 2) {
            arrow = open + "left:" + badgeLeft + "px;top:" + badgeTop + 'px;width:28px;height:100px;">'
              + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else if (chosenDir === 3) {
            arrow = open + "left:" + badgeLeft + "px;top:" + badgeTop + 'px;width:28px;height:100px;">'
              + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          } else {
            arrow = open + "left:" + badgeLeft + "px;top:" + badgeTop + 'px;width:100px;height:28px;">'
              + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
              + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
              + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
          }
          if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
        }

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
