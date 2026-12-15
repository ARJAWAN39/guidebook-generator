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
  // If the canvas is ready, the editor is usable regardless of ambient text
  if (signals.canvasReady) return "ready";
  // Elementor's "Can't Edit? / Safe Mode" screen: the post lock is still
  // held, so the editor never boots. Only classify as safe-mode if not actively loading chrome.
  if (/can't edit\?/i.test(signals.bodyText) && /safe mode/i.test(signals.bodyText)) {
    if (signals.loaderVisible && signals.hasChrome) return "loading";
    return "safe-mode";
  }
  if (signals.loaderVisible) return "loading";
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
      let doc: Document | null = null;
      try {
        doc = frameEl && frameEl.contentDocument ? frameEl.contentDocument : null;
      } catch {
        doc = null;
      }
      const canvasReady = Boolean(
        doc &&
          (doc.querySelector(".elementor-edit-mode, .elementor") !== null) &&
          (doc.querySelectorAll(".elementor-element, .elementor-section, .elementor-widget").length > 0 ||
            (doc.body && doc.body.children.length > 0)),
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
 * Checks for and auto-clicks WordPress/Elementor "Take Over" lock dialogues.
 * If Safe Mode is offered, waits out the lock briefly and reloads once.
 */
export async function ensureEditorReady(page: Page, options: EditorRecoveryOptions = {}): Promise<EditorState> {
  const tag = options.tag ?? "editor-recovery";
  const lockWaitMs = options.lockWaitMs ?? 10_000;
  const bootWaitMs = options.bootWaitMs ?? 25_000;

  // 1. Check for and auto-click WordPress / Elementor post lock Take Over dialogs
  const takeOverSelector = [
    "#post-lock-dialog .button-primary",
    "#post-lock-dialog a[href*='action=edit']",
    ".dialog-elementor-take-over-dialog button",
    ".dialog-elementor-take-over-dialog .dialog-button",
    "button.elementor-button--take-over",
    "button:has-text('Take Over')",
    "a:has-text('Take Over')",
    ".elementor-button:has-text('Take Over')",
  ].join(", ");

  const takeOverBtn = page.locator(takeOverSelector).first();
  if (await takeOverBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
    process.stdout.write(`[${tag}] post lock takeover button detected; clicking Take Over to dismiss lock\n`);
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined),
      takeOverBtn.click({ timeout: 4000 }).catch(() => undefined),
    ]);
    const postTakeoverState = await waitForEditorBoot(page, 15_000);
    if (postTakeoverState === "ready") {
      process.stdout.write(`[${tag}] editor ready immediately after clicking Take Over\n`);
      return postTakeoverState;
    }
  }

  let state = await detectEditorState(page);
  // Auto-dismiss blocking promotional / onboarding modals (e.g. Elementor AI notifications)
  await dismissBlockingModals(page, tag);
  if (state !== "safe-mode") return state;

  if (lockWaitMs <= 0) {
    process.stdout.write(`[${tag}] editor offered Safe Mode; fast-failing per circuit breaker (lockWaitMs=0)\n`);
    return "safe-mode";
  }

  process.stdout.write(
    `[${tag}] editor offered Safe Mode (post lock held); waiting ${Math.round(lockWaitMs / 1000)}s for the lock to clear\n`,
  );
  await page.waitForTimeout(lockWaitMs).catch(() => undefined);

  // Before reloading, re-check if Take Over button appeared
  if (await takeOverBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
    await takeOverBtn.click({ timeout: 3000 }).catch(() => undefined);
  }

  await page.reload({ waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => undefined);
  state = await waitForEditorBoot(page, bootWaitMs);
  return state;
}

/** Matches button labels that safely dismiss promotional modals or guided onboarding tours. */
export const DISMISS_BUTTON_TEXT_RE =
  /^(close|continue|got it|dismiss|skip|skip tour|skip this tour|end tour|exit tour|maybe later|not now|no thanks|don't leave|stay on page)$/i;

export function isDismissButtonText(text: string): boolean {
  const clean = text.trim().toLowerCase();
  return DISMISS_BUTTON_TEXT_RE.test(clean) || /close dialog|dismiss this notice|got it|skip tour/i.test(clean);
}

/**
 * Automatically dismisses promotional modals, onboarding guides, AI feature announcements,
 * and backdrop overlays in Elementor and WordPress admin.
 */
export async function dismissBlockingModals(page: Page, tag = "modal-dismiss"): Promise<boolean> {
  return page
    .evaluate(() => {
      let dismissed = false;

      // 0. Kill CSS scroll-behavior:smooth globally in main doc + preview iframe so scrollIntoView settles in 0ms
      if (document.head && !document.getElementById("guidebook-kill-smooth-scroll")) {
        const s0 = document.createElement("style");
        s0.id = "guidebook-kill-smooth-scroll";
        s0.textContent = "*, html, body { scroll-behavior: auto !important; }";
        document.head.appendChild(s0);
      }
      // 0b. Permanent CSS suppression for Elementor promotional snackbars/toasts & upsell cards
      //     (prevents React re-renders from bringing back "You can enable the Atomic editor anytime..." — ERR-002 / ERR-015)
      if (document.head && !document.getElementById("guidebook-hide-promos")) {
        const sp = document.createElement("style");
        sp.id = "guidebook-hide-promos";
        sp.textContent =
          ".MuiSnackbar-root, [class*='MuiSnackbar'], #elementor-toast, " +
          "#e-announcements-root, .e-announcements-root, [class*='announcements-screen'], " +
          ".elementor-nerd-box, .elementor-panel-nerd-box, [class*='nerd-box'], [class*='ally-promo'], " +
          ".googlesitekit-tour-tooltip, .react-joyride__tooltip, .react-joyride__overlay, .react-joyride__spotlight, " +
          "#react-joyride-portal, .shepherd-element, .shepherd-modal-overlay-container, " +
          ".introjs-tooltip, .introjs-overlay, .wp-pointer " +
          "{ display: none !important; visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }";
        document.head.appendChild(sp);
      }
      const pFrame = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
      try {
        const pDoc = pFrame && pFrame.contentDocument ? pFrame.contentDocument : null;
        if (pDoc && pDoc.head && !pDoc.getElementById("guidebook-kill-smooth-scroll")) {
          const s1 = pDoc.createElement("style");
          s1.id = "guidebook-kill-smooth-scroll";
          s1.textContent = "*, html, body { scroll-behavior: auto !important; }";
          pDoc.head.appendChild(s1);
        }
      } catch {
        // cross-origin safe
      }

      // 1. Target close buttons and action buttons for known modals (Elementor AI, Onboarding, What's New, WP Admin pointers)
      const closeSelectors = [
        "#e-announcements-root button",
        ".e-announcements-root button",
        "[class*='announcements'] button",
        ".dialog-widget-content .dialog-close-button",
        ".dialog-widget-content button.dialog-close-button",
        ".dialog-widget-content .e-dialog-close-button",
        ".dialog-widget-content .dialog-buttons-wrapper button",
        ".dialog-widget-content button",
        ".elementor-templates-modal__header__close",
        "#elementor-notice-bar .elementor-notice-bar__close",
        ".elementor-guide-modal button[aria-label*='Close' i]",
        ".components-guide button[aria-label*='Close' i]",
        ".components-modal__screen-overlay button[aria-label*='Close' i]",
        ".components-modal__header button[aria-label*='Close' i]",
        ".wp-pointer-buttons a.close",
        ".wp-pointer-buttons button",
        ".googlesitekit-tour-tooltip button",
        ".react-joyride__tooltip button",
        ".shepherd-element button",
        "[class*='tour'] button",
        "[class*='onboarding'] button",
        ".e-notice__dismiss",
        ".elementor-control-notice-dismiss",
        "[class*='MuiPopover'] button",
        "[class*='MuiPopper'] button",
        "[role='dialog'] button",
        "[role='tooltip'] button",
        "button[aria-label='Close dialog']",
        "button[aria-label='Close']",
        ".notice-dismiss",
      ];

      for (const sel of closeSelectors) {
        try {
          const els = document.querySelectorAll(sel);
          for (let i = 0; i < els.length; i++) {
            const btn = els[i] as HTMLElement;
            // Never close the structure/navigator panel or media modal here
            if (
              btn.closest("#elementor-navigator") ||
              btn.closest(".elementor-navigator") ||
              btn.closest(".media-modal")
            ) {
              continue;
            }
            const text = (btn.innerText || btn.textContent || btn.getAttribute("aria-label") || "").trim().toLowerCase();
            const dialogHost = btn.closest("[role='dialog'], [role='tooltip'], .wp-pointer, [class*='MuiPopover'], [class*='MuiPopper'], .dialog-widget-content") as HTMLElement | null;
            const hostText = (dialogHost?.innerText || "").toLowerCase();
            // Do not dismiss genuine WordPress/Elementor post-lock Take Over dialogs here (handled by ensureEditorReady)
            if (hostText.includes("take over")) continue;
            const isDismissAction =
              btn.classList.contains("dialog-close-button") ||
              btn.classList.contains("e-notice__dismiss") ||
              btn.classList.contains("elementor-control-notice-dismiss") ||
              btn.classList.contains("eicon-close") ||
              btn.querySelector(".eicon-close, i.eicon-close") !== null ||
              /^(close|continue|got it|dismiss|skip|skip tour|skip this tour|end tour|exit tour|maybe later|not now|no thanks|don't leave|stay on page)$/i.test(text) ||
              /close dialog|dismiss this notice|got it|skip tour/i.test(text);

            if (isDismissAction) {
              const r = btn.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) {
                btn.click();
                dismissed = true;
              }
            }
          }
        } catch {
          // ignore selector errors
        }
      }

      // 1b. Catch floating callouts & onboarding tours ("The Editor has a new home", "Welcome, Ann! / Skip tour")
      const allButtons = document.querySelectorAll("button, a, span[role='button']");
      for (let i = 0; i < allButtons.length; i++) {
        const b = allButtons[i] as HTMLElement;
        if (b.closest("#elementor-navigator, .elementor-navigator, .media-modal, #wpbody-content table, #adminmenu, #wpadminbar")) continue;
        const txt = (b.innerText || b.textContent || "").trim().toLowerCase();
        const isTourSkip =
          txt === "skip tour" || txt === "skip this tour" || txt === "end tour" || txt === "exit tour";
        if (txt !== "got it" && txt !== "dismiss" && !isTourSkip) continue;
        const r = b.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.width < 220 && r.height < 80) {
          b.click();
          dismissed = true;
          if (isTourSkip) {
            let cur: HTMLElement | null = b.parentElement;
            for (let d = 0; d < 6 && cur; d++) {
              const id = (cur.id || "").toLowerCase();
              if (id === "wpbody" || id === "wpcontent" || id === "wpbody-content" || id === "wpwrap" || cur === document.body) break;
              const cs = window.getComputedStyle(cur);
              const cr = cur.getBoundingClientRect();
              if ((cs.position === "fixed" || cs.position === "absolute") && cr.width <= 640 && cr.height <= 520) {
                cur.style.setProperty("display", "none", "important");
                cur.style.setProperty("pointer-events", "none", "important");
                break;
              }
              cur = cur.parentElement;
            }
          }
        }
      }

      // 2. Click close 'X' on bottom snackbars/toasts ("You can enable the Atomic editor anytime from Editor Settings. X",
      //    "Connection lost", Elementor AI, What's New) and hide any remaining stuck overlays.
      //    ERR-017: NEVER scan generic `div` — only match actual dialog/snackbar/alert/fixed overlay elements!
      const snackCands = document.querySelectorAll(
        ".dialog-widget:not(#elementor-navigator):not(.elementor-navigator):not(.elementor-context-menu):not([aria-label*='Structure' i]):not([aria-label*='Navigator' i]), " +
          ".dialog-type-lightbox, " +
          ".elementor-templates-modal, " +
          ".components-modal__screen-overlay, " +
          "#elementor-toast, " +
          ".MuiSnackbar-root, " +
          "[class*='MuiSnackbar'], " +
          "[role='alert'], " +
          "[role='status'], " +
          "div[style*='position: fixed']",
      );
      for (let i = 0; i < snackCands.length; i++) {
        const el = snackCands[i] as HTMLElement;
        // ERR-014 / ERR-017: Never hide or click inside the Elementor V2 Top Bar root (#elementor-editor-wrapper-v2 / <header>),
        // active context menus (.elementor-context-menu), Save menus ([role="menu"]), or Gutenberg's Post sidebar (.editor-sidebar).
        if (
          el.id === "elementor-panel" ||
          el.id === "elementor-editor-wrapper-v2" ||
          el.classList.contains("elementor-context-menu") ||
          el.closest("#elementor-panel, #elementor-navigator, .elementor-navigator, .elementor-context-menu, [role='menu'], .media-modal, header, #elementor-editor-wrapper-v2, .elementor-app-bar, .editor-sidebar, .interface-interface-skeleton__sidebar, .interface-complementary-area, .editor-post-summary, #wpbody-content")
        ) {
          continue;
        }
        if (
          el.querySelector(
            "#elementor-preview-iframe, #elementor-panel, #elementor-editor-wrapper-v2, .elementor-context-menu, header, .elementor-app-bar, .editor-sidebar, .editor-post-summary, button[aria-label='Structure'], button[aria-label='Add Element'], button[aria-label='Save Options']",
          )
        ) {
          continue;
        }
        const sr = el.getBoundingClientRect();
        if (sr.width < 120 || sr.height < 24 || sr.height > 420) continue;
        const text = (el.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (text.length === 0 || text.length > 350) continue;
        const isUnwantedToast =
          text.indexOf("atomic editor") !== -1 ||
          text.indexOf("enable the atomic") !== -1 ||
          (text.indexOf("editor settings") !== -1 && text.indexOf("anytime") !== -1) ||
          text.indexOf("unlock the power") !== -1 ||
          text.indexOf("elementor ai") !== -1 ||
          text.indexOf("what's new") !== -1 ||
          text.indexOf("connection lost") !== -1 ||
          text.indexOf("new home") !== -1;
        if (!isUnwantedToast) continue;

        const closeBtns = el.querySelectorAll("button, [role='button'], a, span, svg");
        for (let bIdx = 0; bIdx < closeBtns.length; bIdx++) {
          const cb = closeBtns[bIdx] as HTMLElement;
          const bTxt = ((cb.innerText || cb.textContent || "") + " " + (cb.getAttribute("aria-label") || "")).trim().toLowerCase();
          if (bTxt.indexOf("activate") !== -1 || bTxt.indexOf("enable") !== -1 || bTxt.indexOf("settings") !== -1) continue;
          const isExplicitClose =
            cb.classList.contains("eicon-close") ||
            cb.classList.contains("dialog-close-button") ||
            cb.querySelector(".eicon-close") !== null ||
            /^(close|dismiss|×|x)$/i.test(bTxt) ||
            bTxt.indexOf("close") !== -1 ||
            bTxt.indexOf("dismiss") !== -1;
          if (!isExplicitClose) continue;
          const br = cb.getBoundingClientRect();
          if (br.width >= 6 && br.width <= 48 && br.height >= 6 && br.height <= 48) {
            if (typeof cb.click === "function") cb.click();
            else cb.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
            dismissed = true;
            break;
          }
        }
        el.style.setProperty("display", "none", "important");
        el.style.setProperty("pointer-events", "none", "important");
        dismissed = true;
      }

      // Also clean any dark backdrop cover and Elementor What's New React portal
      const overlays = document.querySelectorAll(
        ".dialog-widget-mask, .dialog-lightbox-widget-overlay, #e-announcements-root, .e-announcements-root, [class*='announcements-screen']",
      );
      for (let i = 0; i < overlays.length; i++) {
        const ov = overlays[i] as HTMLElement;
        ov.style.setProperty("display", "none", "important");
        ov.style.setProperty("pointer-events", "none", "important");
        dismissed = true;
      }

      // 3. Click close 'X' AND collapse in-panel Elementor promotional cards ("Atomic Elements / Activate now",
      //    "Accessible structure matters / Install now", Nerd Box upsells — note Atomic Elements card is ~410px tall!).
      const panel = document.querySelector("#elementor-panel");
      if (panel) {
        const nerdBoxes = panel.querySelectorAll(
          ".elementor-nerd-box, .elementor-panel-nerd-box, [class*='nerd-box'], [class*='e-promotion'], [class*='ally-promo']",
        );
        for (let i = 0; i < nerdBoxes.length; i++) {
          const nb = nerdBoxes[i] as HTMLElement;
          nb.style.setProperty("display", "none", "important");
          dismissed = true;
        }
        const candidates = panel.querySelectorAll("div, section, aside");
        for (let i = 0; i < candidates.length; i++) {
          const card = candidates[i] as HTMLElement;
          if (
            card.id === "elementor-panel" ||
            card.id === "elementor-panel-content-wrapper" ||
            card.id === "elementor-panel-elements-wrapper" ||
            card.id === "elementor-controls"
          ) {
            continue;
          }
          // Never hide a wrapper that actually contains widget tiles or real form inputs
          if (
            card.querySelector(
              "#elementor-panel-elements-search-input, .elementor-element-wrapper, [data-library-element-type], #elementor-panel [draggable='true'], input[data-setting], textarea[data-setting], select[data-setting]",
            )
          ) {
            continue;
          }
          const cr = card.getBoundingClientRect();
          if (cr.width < 120 || cr.height < 36 || cr.height > 720) continue;
          const rawTxt = (card.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
          const isAtomicPromo =
            rawTxt.indexOf("atomic elements") !== -1 &&
            (rawTxt.indexOf("activate now") !== -1 || rawTxt.indexOf("build with modern") !== -1 || rawTxt.indexOf("learn more") !== -1);
          const isAllyPromo =
            rawTxt.indexOf("accessible structure matters") !== -1 && rawTxt.indexOf("install now") !== -1;
          if (!isAtomicPromo && !isAllyPromo) continue;

          // Skip outer parent wrappers when a tighter inner promo card also matches
          let hasMatchingChild = false;
          const innerDivs = card.querySelectorAll("div, section, aside");
          for (let cIdx = 0; cIdx < innerDivs.length; cIdx++) {
            const child = innerDivs[cIdx] as HTMLElement;
            const ct = (child.innerText || "").replace(/\s+/g, " ").trim().toLowerCase();
            if (
              (ct.indexOf("atomic elements") !== -1 && ct.indexOf("activate now") !== -1) ||
              (ct.indexOf("accessible structure matters") !== -1 && ct.indexOf("install now") !== -1)
            ) {
              const chr = child.getBoundingClientRect();
              if (chr.width >= 120 && chr.height >= 36) {
                hasMatchingChild = true;
                break;
              }
            }
          }
          if (hasMatchingChild) continue;

          // Click the card's own close 'X' button/icon first so Elementor persists the dismissal
          const cardBtns = card.querySelectorAll("button, [role='button'], span, i, svg");
          for (let bIdx = 0; bIdx < cardBtns.length; bIdx++) {
            const cb = cardBtns[bIdx] as HTMLElement;
            const bTxt = ((cb.innerText || cb.textContent || "") + " " + (cb.getAttribute("aria-label") || "") + " " + (cb.getAttribute("title") || "")).trim().toLowerCase();
            if (
              bTxt.indexOf("activate") !== -1 ||
              bTxt.indexOf("install") !== -1 ||
              bTxt.indexOf("learn") !== -1 ||
              bTxt.indexOf("new") !== -1
            ) {
              continue;
            }
            const br = cb.getBoundingClientRect();
            // Close 'X' sits near top-right of the promo card and is compact (<= 44x44px)
            if (
              br.width >= 6 &&
              br.width <= 44 &&
              br.height >= 6 &&
              br.height <= 44 &&
              br.top <= cr.top + 56 &&
              br.right >= cr.right - 64
            ) {
              if (typeof cb.click === "function") cb.click();
              else cb.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
              dismissed = true;
              break;
            }
          }
          card.style.setProperty("display", "none", "important");
          dismissed = true;
        }
      }

      return dismissed;
    })
    .then((didDismiss) => {
      if (didDismiss) {
        process.stdout.write(`[${tag}] dismissed blocking promotional modal / overlay\n`);
      }
      return didDismiss;
    })
    .catch(() => false);
}

/**
 * Closes Elementor's floating Structure / Navigator window when open.
 * Elementor v4 auto-opens Structure on initial boot and after inserting a container,
 * covering the right side of the canvas unless explicitly closed outside Chapter 6.
 */
export async function closeFloatingStructurePanel(page: Page, tag = "close-structure"): Promise<boolean> {
  const closed = await page
    .evaluate(() => {
      const nav = document.querySelector("#elementor-navigator") as HTMLElement | null;
      if (nav) {
        const nr = nav.getBoundingClientRect();
        const ns = window.getComputedStyle(nav);
        if (nr.width > 10 && nr.height > 10 && ns.display !== "none" && ns.visibility !== "hidden") {
          const closeEl = nav.querySelector(
            "#elementor-navigator__close, .elementor-navigator__close, button[aria-label*='Close' i], .eicon-close",
          ) as HTMLElement | null;
          if (closeEl) {
            closeEl.click();
            return true;
          }
          const topToggle = document.querySelector(
            "header button[aria-label='Structure'], header button[aria-label='Navigator'], #elementor-panel-footer-navigator",
          ) as HTMLElement | null;
          if (topToggle) {
            topToggle.click();
            return true;
          }
        }
      }
      // Elementor v4 React/MUI floating Structure window
      const btns = document.querySelectorAll("button, [role='button']");
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i] as HTMLElement;
        if (b.closest("#elementor-panel, header")) continue;
        const aria = (b.getAttribute("aria-label") || b.getAttribute("title") || "").trim().toLowerCase();
        const txt = (b.innerText || "").trim();
        const cls = ((b.className || "") as unknown as string).toString().toLowerCase();
        const icon = b.querySelector("i, svg");
        const ic = icon ? (((icon as HTMLElement).className || "") as unknown as string).toString().toLowerCase() : "";
        const isClose =
          aria === "close" ||
          aria === "close structure" ||
          aria === "close navigator" ||
          txt === "×" ||
          txt === "x" ||
          cls.indexOf("close") !== -1 ||
          ic.indexOf("close") !== -1;
        if (!isClose) continue;
        const r = b.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.width > 80 || r.height > 80) continue;
        let cur: HTMLElement | null = b.parentElement;
        for (let d = 0; d < 5 && cur; d++) {
          const t = (cur.innerText || "").trim();
          if (t.indexOf("Structure") === 0 || (t.indexOf("Structure") !== -1 && t.length < 3000)) {
            b.click();
            return true;
          }
          cur = cur.parentElement;
        }
      }
      return false;
    })
    .catch(() => false);
  if (closed) {
    process.stdout.write(`[${tag}] closed floating Structure panel\n`);
    await page.waitForTimeout(250).catch(() => undefined);
  }
  return closed;
}

/**
 * Fast readiness check for an already-open Elementor editor session (<100ms when warm).
 * Never gates on `.elementor-element-wrapper > 5`, which breaks on Elementor v4 Atomic Elements
 * and whenever the left sidebar is showing a widget's settings instead of Elements.
 */
export async function ensureEditorBootedFast(page: Page, timeoutMs = 20_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await page
      .evaluate(() => {
        const loaders = document.querySelectorAll("#elementor-loading, .elementor-loading");
        for (let i = 0; i < loaders.length; i++) {
          const lr = (loaders[i] as HTMLElement).getBoundingClientRect();
          const ls = window.getComputedStyle(loaders[i] as HTMLElement);
          if (lr.width > 0 && lr.height > 0 && ls.display !== "none" && ls.visibility !== "hidden" && ls.opacity !== "0") {
            return false;
          }
        }
        const hasChrome = Boolean(document.querySelector("#elementor-panel, .elementor-panel, header button"));
        if (!hasChrome) return false;
        const frameEl = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        if (!frameEl) return false;
        try {
          const doc = frameEl.contentDocument;
          if (!doc || !doc.body) return false;
          const els = doc.querySelectorAll(".elementor-element, [data-element_type], .e-con, .elementor-section");
          for (let i = 0; i < els.length; i++) {
            const r = (els[i] as HTMLElement).getBoundingClientRect();
            if (r.width > 0 && r.height > 0) return true;
          }
          return (doc.body.innerText || "").replace(/\s+/g, " ").trim().length > 80;
        } catch {
          return true;
        }
      })
      .catch(() => false);
    if (ready === null) {
      // Minimal unit-test mock (evaluate returns null instead of boolean) — skip polling
      return false;
    }
    if (ready) {
      await stabilizeCanvasAnimations(page);
      return true;
    }
    await page.waitForTimeout(400).catch(() => undefined);
  }
  return false;
}

/**
 * Resets the live Elementor workspace in-place (<150ms, ZERO page.reload()):
 * closes Media Library modal, closes floating Structure panel (unless requested to keep open),
 * clears inline widget selection, and returns the left sidebar to the Elements grid.
 */
export async function resetEditorWorkspace(
  page: Page,
  options: { keepStructureOpen?: boolean; tag?: string } = {},
): Promise<void> {
  const tag = options.tag || "workspace-reset";
  try {
    // 1. Close WordPress Media Modal if open
    const mediaClose = page.locator(".media-modal .media-modal-close").first();
    if (await mediaClose.isVisible({ timeout: 200 }).catch(() => false)) {
      await mediaClose.click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(200).catch(() => undefined);
    }
    // 2. Close floating Structure window unless Chapter 6 owns it
    if (!options.keepStructureOpen) {
      await closeFloatingStructurePanel(page, tag);
    }
    // 3. Return left sidebar to Elements grid ONLY if search input is not already visible
    const searchVisible = await page
      .locator("#elementor-panel-elements-search-input, input[placeholder*='Search Widget' i]")
      .first()
      .isVisible({ timeout: 200 })
      .catch(() => false);
    if (!searchVisible) {
      const classicAdd = page.locator("#elementor-panel-header-add-button").first();
      const topAdd = page.locator("header button[aria-label='Add Element']").first();
      if (await classicAdd.isVisible({ timeout: 200 }).catch(() => false)) {
        await classicAdd.click({ timeout: 1500 }).catch(() => undefined);
        await page.waitForTimeout(200).catch(() => undefined);
      } else if (await topAdd.isVisible({ timeout: 200 }).catch(() => false)) {
        await topAdd.click({ timeout: 1500 }).catch(() => undefined);
        await page.waitForTimeout(200).catch(() => undefined);
      }
    }
    // 4. Clear active widget outline inside preview iframe & stabilize typewriter animations
    await stabilizeCanvasAnimations(page);
  } catch {
    // Best-effort workspace reset
  }
}

/**
 * Stabilizes live JS typewriter / rotating-headline animations inside `#elementor-preview-iframe`
 * so screenshots and bounding-box measurements never catch mid-backspace strings or trailing `|` cursors.
 */
export async function stabilizeCanvasAnimations(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const frameEl = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
      const doc = frameEl && frameEl.contentDocument ? frameEl.contentDocument : null;
      if (!doc || !doc.head || !doc.body) return;

      if (!doc.getElementById("guidebook-canvas-stabilizer")) {
        const st = doc.createElement("style");
        st.id = "guidebook-canvas-stabilizer";
        st.textContent = `
          *, html, body {
            scroll-behavior: auto !important;
          }
          .typed-cursor,
          .elementor-headline-typing-cursor,
          [class*="typed-cursor"],
          [class*="typing-cursor"],
          .ti-cursor {
            display: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
          }
        `;
        doc.head.appendChild(st);
      }

      // Freeze Typed.js / custom interval-driven typewriter nodes by restoring their longest phrase
      const win = frameEl?.contentWindow as (Window & { Typed?: unknown }) | null;
      void win;
      const dynWrappers = doc.querySelectorAll(
        ".elementor-headline-dynamic-wrapper, [data-strings], [data-words], [data-typed-items], [data-rotate]",
      );
      for (let i = 0; i < dynWrappers.length; i++) {
        const wrap = dynWrappers[i] as HTMLElement;
        const firstPhrase = wrap.querySelector(".elementor-headline-dynamic-text") as HTMLElement | null;
        if (firstPhrase && (firstPhrase.textContent || "").trim()) {
          firstPhrase.style.display = "inline";
          firstPhrase.style.opacity = "1";
          firstPhrase.style.visibility = "visible";
        }
        const rawAttr =
          wrap.getAttribute("data-strings") ||
          wrap.getAttribute("data-words") ||
          wrap.getAttribute("data-typed-items") ||
          wrap.getAttribute("data-rotate") ||
          "";
        if (rawAttr && (!firstPhrase || !(firstPhrase.textContent || "").trim())) {
          try {
            const parsed = JSON.parse(rawAttr);
            if (Array.isArray(parsed) && typeof parsed[0] === "string" && parsed[0].trim()) {
              wrap.textContent = parsed[0].trim();
            }
          } catch {
            const firstPart = rawAttr.split(/[,|]/)[0]?.replace(/^[\s"'\[]+|[\s"'\]]+$/g, "");
            if (firstPart) wrap.textContent = firstPart;
          }
        }
      }

      // Strip literal trailing pipe cursor characters (e.g. "Solutions for Cleaner |") in hero headings
      const headings = doc.querySelectorAll("h1, h2, .elementor-heading-title");
      for (let i = 0; i < headings.length; i++) {
        const h = headings[i] as HTMLElement;
        const walker = doc.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        let tn = walker.nextNode();
        while (tn) {
          const val = tn.textContent || "";
          if (/\|\s*$/.test(val) && val.trim() === "|") {
            tn.textContent = "";
          } else if (/[A-Za-z]\s*\|\s*$/.test(val)) {
            tn.textContent = val.replace(/\s*\|\s*$/, "");
          }
          tn = walker.nextNode();
        }
      }

      try {
        doc.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
      const active = doc.activeElement as HTMLElement | null;
      if (active && typeof active.blur === "function") active.blur();
      const eds = doc.querySelectorAll(".elementor-element-editable, .elementor-inline-editing");
      for (let i = 0; i < eds.length; i++) {
        eds[i].classList.remove("elementor-element-editable");
      }
    })
    .catch(() => undefined);
}


