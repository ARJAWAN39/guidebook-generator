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
    const badgeLefts = [sb.right - 15, tb.right - 45];
    const badgeTops = [sb.top + 10, tb.bottom - 15];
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

      const badge = document.createElement("div");
      badge.className = "guidebook-annotation-badge";
      badge.style.position = "fixed";
      badge.style.top = `${Math.max(4, Math.min(Math.round(badgeTops[i]), vh - 34))}px`;
      badge.style.left = `${Math.max(4, Math.min(Math.round(badgeLefts[i]), vw - 34))}px`;
      badge.style.width = "30px";
      badge.style.height = "30px";
      badge.style.backgroundColor = "#e11d48";
      badge.style.color = "#ffffff";
      badge.style.fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
      badge.style.fontSize = "19px";
      badge.style.fontWeight = "800";
      badge.style.lineHeight = "30px";
      badge.style.textAlign = "center";
      badge.style.borderRadius = "50%";
      badge.style.boxShadow = "0 0 0 2.5px #ffffff, 0 3px 10px rgba(0, 0, 0, 0.45)";
      badge.style.pointerEvents = "none";
      badge.style.zIndex = "1000000";
      badge.style.display = "flex";
      badge.style.alignItems = "center";
      badge.style.justifyContent = "center";
      badge.textContent = ["↙", "↑"][i];
      document.body.appendChild(badge);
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
  if (stepLogin) {
    md += renderScreenshot(stepLogin, "WordPress Administrator Login Gateway");
  } else {
    md += `1. Open your web browser and navigate to: [\`${cleanUrl}/wp-admin/\`](${cleanUrl}/wp-admin/).\n`;
    md += `2. Enter your assigned username or email address in the **Username or Email Address** field.\n`;
    md += `3. Enter your password in the **Password** field.\n`;
    md += `4. Click the blue **Log In** button.\n`;
    md += `5. When you finish your editing session, hover over your name in the top-right corner and click **Log Out**.\n\n`;
  }

  // 2b. Dashboard overview (merged into section 2)
  md += `### Understanding the WordPress Control Room Layout\n`;
  if (stepDashboard) {
    md += renderScreenshot(stepDashboard, "WordPress Admin Dashboard and Navigation Sidebar");
  }
  return md;
}
