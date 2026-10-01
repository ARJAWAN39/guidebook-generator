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
      const isSidebarSel = (s: string) => s.toLowerCase().indexOf("adminmenu") !== -1;
      const isToolbarSel = (s: string) => {
        const l = s.toLowerCase();
        return l.indexOf("wpadminbar") !== -1 || l.indexOf("wp-toolbar") !== -1 || l.indexOf("admin-toolbar") !== -1;
      };
      for (let selIdx = 0; selIdx < selectors.length; selIdx++) {
        const wantSidebar = isSidebarSel(selectors[selIdx]);
        const wantToolbar = isToolbarSel(selectors[selIdx]);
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

        // 2. Number-only badge placed OUTSIDE every highlighted box on the
        // roomiest side or corner, sliding until clear, so it never covers
        // readable text and never leaves the viewport. Falls back to the
        // clamped corner only when fully boxed in.
        // (Inline logic only here — named helpers inside evaluate callbacks
        // get __name-wrapped and throw in the browser.)
        const badgeSize = 30;
        const gap = 10;
        const margin = 6;
        const pad = 3;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let badgeLeft = -1;
        let badgeTop = -1;
        let chosenBase = -1;
        // [baseLeft, baseTop, slideMode]: 0 = slide vertically, 1 = slide
        // horizontally, 2 = slide diagonally. Sides first (nearest the box),
        // then corners, so the badge stays glued to its box when possible.
        const bases: Array<[number, number, number]> = [
          [Math.round(rect.left - badgeSize - gap), Math.round(rect.top), 0],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top), 0],
          [Math.round(rect.left), Math.round(rect.top - badgeSize - gap), 1],
          [Math.round(rect.left), Math.round(rect.top + rect.height + gap), 1],
          [Math.round(rect.left - badgeSize - gap), Math.round(rect.top - badgeSize - gap), 2],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top - badgeSize - gap), 2],
          [Math.round(rect.left - badgeSize - gap), Math.round(rect.top + rect.height + gap), 2],
          [Math.round(rect.left + rect.width + gap), Math.round(rect.top + rect.height + gap), 2],
        ];
        // Keep badge glued to its box (max ~36px slide, ~40px detach).
        // Larger drifts detach the number from its red box (e.g. admin-bar
        // badge ending up hundreds of px down the page), which is worse
        // than a tight corner overlap. Two passes: strict 5-point text
        // check first, then lenient center-only check. Near beats far.
        const slideOffsets: number[] = [0, 12, -12, 24, -24, 36, -36];
        const maxDetach = 40;
        for (let pass = 0; pass < 2 && badgeLeft < 0; pass++) {
          const strict = pass === 0;
          for (let bi2 = 0; bi2 < bases.length && badgeLeft < 0; bi2++) {
            const slideMode = bases[bi2][2];
            for (let si = 0; si < slideOffsets.length && badgeLeft < 0; si++) {
              const off = slideOffsets[si];
              const candLeft = slideMode === 0 ? bases[bi2][0] : bases[bi2][0] + off;
              const candTop = slideMode === 1 ? bases[bi2][1] : bases[bi2][1] + off;
            if (
              candLeft < margin ||
              candTop < margin ||
              candLeft + badgeSize > vw - margin ||
              candTop + badgeSize > vh - margin
            ) {
              continue;
            }
            // Proximity guard: reject candidates detached from their own box.
            const dx = Math.max(rect.left - (candLeft + badgeSize), candLeft - (rect.left + rect.width), 0);
            const dy = Math.max(rect.top - (candTop + badgeSize), candTop - (rect.top + rect.height), 0);
            if (dx > maxDetach || dy > maxDetach || Math.sqrt(dx * dx + dy * dy) > maxDetach) {
              continue;
            }
            let blocked = false;
            for (let qi = 0; qi < boxRects.length && !blocked; qi++) {
              const b = boxRects[qi];
              if (
                candLeft < b.right + pad &&
                candLeft + badgeSize > b.left - pad &&
                candTop < b.bottom + pad &&
                candTop + badgeSize > b.top - pad
              ) {
                blocked = true;
              }
            }
            for (let pi = 0; pi < placedBadges.length && !blocked; pi++) {
              const pb = placedBadges[pi];
              if (
                candLeft < pb.right &&
                candLeft + badgeSize > pb.left &&
                candTop < pb.bottom &&
                candTop + badgeSize > pb.top
              ) {
                blocked = true;
              }
            }
            // Text awareness: strict pass needs all five sample points
            // across the badge on text-free elements; lenient pass needs
            // only the center clear (rim may touch a glyph edge). Our
            // overlays are pointer-events:none so they never match.
            if (!blocked) {
              const spots: Array<[number, number]> = strict
                ? [
                    [candLeft + badgeSize / 2, candTop + badgeSize / 2],
                    [candLeft + 4, candTop + 4],
                    [candLeft + badgeSize - 4, candTop + 4],
                    [candLeft + 4, candTop + badgeSize - 4],
                    [candLeft + badgeSize - 4, candTop + badgeSize - 4],
                  ]
                : [[candLeft + badgeSize / 2, candTop + badgeSize / 2]];
              for (let ei = 0; ei < spots.length && !blocked; ei++) {
                const hit = document.elementFromPoint(spots[ei][0], spots[ei][1]);
                if (hit) {
                  const tag = hit.tagName;
                  if (/^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|VIDEO|CANVAS|IFRAME)$/.test(tag)) {
                    blocked = true;
                  } else {
                    const kids = hit.childNodes;
                    for (let ni = 0; ni < kids.length; ni++) {
                      const n = kids[ni] as Text;
                      if (n.nodeType === 3 && n.textContent && n.textContent.replace(/\s+/g, "")) {
                        blocked = true;
                        break;
                      }
                    }
                  }
                }
              }
            }
            if (!blocked) {
              badgeLeft = candLeft;
              badgeTop = candTop;
              chosenBase = bi2;
            }
            }
          }
        }
        if (badgeLeft < 0) {
          badgeLeft = Math.max(margin, Math.round(rect.left - 12));
          badgeTop = Math.max(margin, Math.round(rect.top - 12));
        }

        placedBadges.push({
          top: badgeTop,
          bottom: badgeTop + badgeSize,
          left: badgeLeft,
          right: badgeLeft + badgeSize,
        });

        // 3. Bold red circular arrow badge pointing at its box (no numbers).
        // Arrow direction follows the winning placement base: left/right/
        // top/bottom sides, then the four corners; fallback sits top-left.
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
        badge.style.fontSize = "19px";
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
        const arrowByBase = ["→", "←", "↓", "↑", "↘", "↙", "↗", "↖"];
        badge.textContent = arrowByBase[chosenBase] || "↘";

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
