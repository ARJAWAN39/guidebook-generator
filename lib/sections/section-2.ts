import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";

export const DASHBOARD_HIGHLIGHT_SELECTORS = ["#adminmenu", "#wpadminbar"];
export const DASHBOARD_LABELS = ["Navigation Sidebar", "Top Admin Toolbar"];
export const LOGIN_HIGHLIGHT_SELECTORS = ["#user_login", "#user_pass", "#wp-submit"];
export const LOGIN_LABELS = ["Username Field", "Password Field", "Log In Button"];

const TITLE_TOKENS =
  /main wordpress dashboard overview|dashboard overview|control room layout|admin dashboard and|wordpress dashboard & navigation/i;
const EXCLUDE_TOKENS =
  /visit site|view site|wp-admin-bar-site-name|elementor|add new|post-new|post\.php|edit\.php|upload|login/i;

function identityHaystack(step: PlanStep): string {
  return `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
}

function isDashboardIdentity(step: PlanStep): boolean {
  const haystack = identityHaystack(step);
  if (EXCLUDE_TOKENS.test(haystack)) return false;
  return TITLE_TOKENS.test(haystack);
}

export function buildDashboardStep(stepIndex: number): PlanStep {
  return {
    id: "section-dashboard-overview",
    stepNumber: stepIndex,
    sectionTitle: "3. WordPress Dashboard & Navigation",
    title: "Main WordPress Dashboard Overview",
    instruction:
      "Use the left navigation sidebar [Navigation Sidebar] to access content sections and the top admin bar [Top Admin Toolbar] for shortcuts and cache controls.",
    urlPath: "index.php",
    action: "navigate",
    highlightSelectors: [...DASHBOARD_HIGHLIGHT_SELECTORS],
    labels: [...DASHBOARD_LABELS],
    figureCaption: `Figure ${stepIndex} — WordPress Admin Dashboard and Left Navigation`,
    calloutNote: "Ignore update badges and promotional notices during routine updates.",
    preferPlanHighlights: true,
  };
}

export function buildLoginStep(stepIndex: number): PlanStep {
  return {
    id: "section-login-portal",
    stepNumber: stepIndex,
    sectionTitle: "2. System Access & Security",
    title: "WordPress Admin Login Portal",
    instruction:
      "Enter your username [Username Field] and password [Password Field], then click Log In [Log In Button] to access the dashboard.",
    urlPath: "wp-login.php",
    action: "navigate",
    highlightSelectors: [...LOGIN_HIGHLIGHT_SELECTORS],
    labels: [...LOGIN_LABELS],
    figureCaption: `Figure ${stepIndex} — WordPress Administrator Login Gateway`,
    calloutNote: "Never share master administrator credentials over unencrypted channels.",
  };
}

export function isLoginStep(step: PlanStep): boolean {
  const h = identityHaystack(step);
  if (/elementor|dashboard|edit\.php|upload|post-new/i.test(h)) return false;
  return /wp-login|login portal|login gateway|log in safely/i.test(h);
}

/** Dashboard figure identity (Figure 2). Login steps never match this. */
export function isDashboardStep(step: PlanStep): boolean {
  return isDashboardIdentity(step);
}

/**
 * Normalise any dashboard-overview step (whatever the LLM named it) to the
 * curated sidebar + top-bar targets. Skips the Visit-Site and cache hover
 * steps that share index.php but target specific admin-bar menus.
 */
export function pinDashboardHighlights(steps: PlanStep[]): PlanStep[] {
  return steps.map((st) => {
    const text = `${st.title} ${st.sectionTitle}`;
    const isDashboardView =
      st.urlPath === "index.php" &&
      /dashboard/i.test(text) &&
      !/visit site|view site|cache|purge|elementor/i.test(text) &&
      !(st.targetSelector || "").includes("wp-admin-bar-");
    if (!isDashboardView) return st;
    return {
      ...st,
      highlightSelectors: [...DASHBOARD_HIGHLIGHT_SELECTORS],
      labels: [...DASHBOARD_LABELS],
      preferPlanHighlights: true,
    };
  });
}

export const section2: SectionModule = {
  id: "section-2",
  title: "System Access & WordPress Control Room",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    let idx = startIndex;
    const steps = [buildLoginStep(idx++), buildDashboardStep(idx++)];
    // Dashboard figure caption counts the login figure first.
    steps[1].figureCaption = `Figure ${steps[1].stepNumber} — WordPress Admin Dashboard and Left Navigation`;
    return { steps, nextIndex: idx };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isDashboardIdentity(step) || isLoginStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isDashboardIdentity(s.step));
  },
  guideTitle: "2. System Access & WordPress Control Room",
  tocLine: `- [2. System Access & WordPress Control Room](#2-access)`,
  takes: [
    { key: "login", slot: "login", match: (s) => isLoginStep(s.step) },
    { key: "dashboard", slot: "dashboard", match: (s) => section2.ownsPlanStep(s.step) },
  ],
  renderGuide: (ctx, taken) =>
    renderControlRoomSection({
      cleanUrl: ctx.cleanUrl,
      stepLogin: taken.login[0],
      stepDashboard: taken.dashboard[0],
      renderScreenshot: ctx.renderScreenshot,
    }),
};

export function findLoginExecutedStep(
  steps: ExecutedStep[],
  usedIds: Set<string>,
): ExecutedStep | undefined {
  return steps.find((s) => !usedIds.has(s.step.id) && isLoginStep(s.step));
}

export interface DashboardAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Section 1 owns its annotation end-to-end: hides promo notices, draws the
 * sidebar + toolbar boxes, and pins badge 1 to the sidebar's top-right
 * corner and badge 2 to the toolbar's bottom-right corner. Fixed spots —
 * no searching, so badges can never drift down the page. The generic
 * run-scan / visual-annotator path is NOT used for this section.
 */
export async function annotateDashboardControls(page: Page): Promise<DashboardAnnotationResult> {
  await page
    .evaluate(() => {
      let styleEl = document.getElementById("guidebook-cleaner-styles") as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "guidebook-cleaner-styles";
        styleEl.textContent = [
          ".notice:not(.notice-error), .update-nag, .updated:not(#message), .is-dismissible,",
          'div[class*="notice-"]:not(.notice-error), div[class*="promo"], div[class*="upsell"],',
          ".e-notice, .yoast-notification, .yoast-alert { display: none !important; }",
        ].join("\n");
        document.head.appendChild(styleEl);
      }
    })
    .catch(() => {
      process.stdout.write("[section-2:annotate:dashboard] notice-cleaner injection failed\n");
    });

  return page.evaluate(() => {
    // NOTE: no nested named functions/arrows in here — the bundler wraps
    // them with __name() which is undefined in the browser. Flat loops only.
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sidebarSels = ["#adminmenu", "#adminmenuwrap", "#adminmenumain"];
    const toolbarSels = ["#wpadminbar", "#wp-toolbar"];
    let sidebarEl: HTMLElement | null = null;
    for (let s = 0; s < sidebarSels.length && !sidebarEl; s++) {
      const els = document.querySelectorAll(sidebarSels[s]);
      for (let e = 0; e < els.length && !sidebarEl; e++) {
        const h = els[e] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
        const r = h.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        sidebarEl = h;
      }
    }
    let toolbarEl: HTMLElement | null = null;
    for (let s = 0; s < toolbarSels.length && !toolbarEl; s++) {
      const els = document.querySelectorAll(toolbarSels[s]);
      for (let e = 0; e < els.length && !toolbarEl; e++) {
        const h = els[e] as HTMLElement;
        const style = window.getComputedStyle(h);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
        const r = h.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        toolbarEl = h;
      }
    }
    const sb = sidebarEl
      ? sidebarEl.getBoundingClientRect()
      : { left: 0, top: 32, width: 160, height: vh - 32, right: 160, bottom: vh };
    const tb = toolbarEl
      ? toolbarEl.getBoundingClientRect()
      : { left: 0, top: 0, width: vw, height: 32, right: vw, bottom: 32 };

    const boxes = [sb, tb];
    const badgeLabels = ["Navigation Sidebar", "Top Admin Toolbar"];

    const labels: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const box = document.createElement("div");
      box.className = "guidebook-annotation-box";
      box.style.position = "fixed";
      box.style.top = `${Math.round(b.top - 2)}px`;
      box.style.left = `${Math.round(b.left - 2)}px`;
      box.style.width = `${Math.round(b.width + 4)}px`;
      box.style.height = `${Math.round(b.height + 4)}px`;
      box.style.border = "2.5px solid #e11d48";
      box.style.borderRadius = "6px";
      box.style.backgroundColor = "rgba(225, 29, 72, 0.08)";
      box.style.boxShadow = "0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25)";
      box.style.pointerEvents = "none";
      box.style.zIndex = "999999";
      document.body.appendChild(box);

      // Straight pointer arrow, no numbered badge: red shaft with white
      // casing and arrowhead, glued to the first box side with room.
      {
        const ac = "#e11d48";
        const cy = Math.round((b.top + b.bottom) / 2);
        const cx = Math.round((b.left + b.right) / 2);
        const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
        const close = "</svg>";
        let arrow = "";
        if (b.right + 104 <= vw - 4) {
          const ax = Math.round(b.right - 2);
          const ay = Math.max(4, Math.min(cy - 14, vh - 32));
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
            + '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.left - 104 >= 4) {
          const ax = Math.round(b.left - 98);
          const ay = Math.max(4, Math.min(cy - 14, vh - 32));
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:100px;height:28px;">'
            + '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.bottom + 104 <= vh - 4) {
          const ax = Math.max(4, Math.min(cx - 14, vw - 32));
          const ay = Math.round(b.bottom - 2);
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
            + '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="14" y1="98" x2="14" y2="22" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M14,4 L5,22 L23,22 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        } else if (b.top - 104 >= 4) {
          const ax = Math.max(4, Math.min(cx - 14, vw - 32));
          const ay = Math.round(b.top - 98);
          arrow = open + "left:" + ax + "px;top:" + ay + 'px;width:28px;height:100px;">'
            + '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
            + '<line x1="14" y1="2" x2="14" y2="78" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
            + '<path d="M14,96 L5,78 L23,78 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
        }
        if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
      }
      labels.push(badgeLabels[i]);
    }
    return { count: labels.length, labels };
  });
}

/**
 * Section 1 owns its screenshot capture: viewport PNG of the annotated
 * dashboard, with the same PII masking and retry fallback the generic path
 * uses. Called by the runner instead of the generic capture path.
 */
export async function captureDashboardScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  try {
    return await page.screenshot({
      type: "png",
      fullPage: false,
      animations: "disabled",
      ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
      timeout: 8000,
    });
  } catch {
    try {
      return await page.screenshot({ type: "png", fullPage: false, animations: "disabled", timeout: 6000 });
    } catch {
      process.stdout.write("[section-2:capture:dashboard] all capture attempts failed\n");
      return null;
    }
  }
}

export interface ControlRoomRenderArgs {
  cleanUrl: string;
  stepLogin?: ExecutedStep;
  stepDashboard?: ExecutedStep;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string) => string;
}

/**
 * Renders guidebook section 2 (System Access & WordPress Control Room),
 * including Figure 2. The synthesizer calls this instead of inlining the
 * markdown — all Figure 2 content lives in the dashboard section file.
 */
export function renderControlRoomSection(args: ControlRoomRenderArgs): string {
  const { cleanUrl, stepLogin, stepDashboard, renderScreenshot } = args;
  let md = `## 2. System Access & WordPress Control Room\n\n`;
  md += `### How to Log In Safely\n`;
  md += `Open your login page and sign in with your assigned account:\n\n`;
  md += `1. Open your web browser and go to [\`${cleanUrl}/wp-admin/\`](${cleanUrl}/wp-admin/). You will see the login card.\n`;
  md += `2. Type your username or email address in the **Username or Email Address** field [Username Field].\n`;
  md += `3. Type your password in the **Password** field [Password Field].\n`;
  md += `4. Click the blue **Log In** button [Log In Button].\n`;
  md += `5. Tick **Remember Me** only on your own private computer, never on a shared one. If you forget your password, click **Lost your password?** below the card.\n\n`;
  if (stepLogin) {
    md += renderScreenshot(stepLogin, "WordPress Administrator Login Gateway");
    if (stepLogin.step.calloutNote) md += `*Tip: ${stepLogin.step.calloutNote}*\n\n`;
  } else {
    md += `6. When you finish your editing session, hover over your name in the top-right corner and click **Log Out**.\n\n`;
  }

  // 2b. Dashboard overview (merged into section 2)
  md += `### Understanding the WordPress Control Room Layout\n`;
  md += `After logging in you land in the control room. It has three areas to learn:\n\n`;
  md += `1. Look at the dark menu down the left side [Navigation Sidebar] — Dashboard, Posts, Media, Pages, Comments, Appearance, Plugins, Users, Tools, Settings. All daily work starts here.\n`;
  md += `2. Look at the thin bar across the very top [Top Admin Toolbar] — it shows your site name (hover it to visit the live public site) and your account menu on the right (to log out).\n`;
  md += `3. Read the panels in the middle: **At a Glance** (how many pages and posts the site has), **Quick Draft** (jot down a draft idea), **WordPress Events and News**, and **Site Health Status**.\n\n`;
  if (stepDashboard) {
    md += renderScreenshot(stepDashboard, "WordPress Admin Dashboard and Navigation Sidebar");
    if (stepDashboard.step.calloutNote) md += `*Tip: ${stepDashboard.step.calloutNote}*\n\n`;
  }
  return md;
}
