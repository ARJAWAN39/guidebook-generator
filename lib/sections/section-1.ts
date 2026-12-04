/**
 * Section 1 — Getting Started, Access & Safety.
 *
 * Static welcome/safety content plus the WordPress login figure. The login
 * step lives here (not in the Dashboard chapter) so the first chapter covers
 * getting in, and the second chapter can focus only on the control room.
 */
import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { injectVisualAnnotations } from "../scans/visual-annotator";

export const LOGIN_STEP_ID = "section-login-portal";
export const LOGIN_TITLE = "WordPress Login Portal";

export interface WelcomeRenderArgs {
  domain: string;
  businessType: string;
  exampleFileStem: string;
  usersChapter?: number;
  settingsChapter?: number;
}

export function renderWelcomeSection(args: WelcomeRenderArgs): string {
  const { domain, exampleFileStem, usersChapter, settingsChapter } = args;
  let md = `## 1. Getting Started, Access & Safety\n\n`;
  md += `### About This Handbook\n`;
  md += `This handbook is your step-by-step guide to managing **${domain}**, a WordPress website built with Elementor as the visual page builder. You do not need any technical background to use this guide. Every instruction names the exact menu, button, or panel to click — follow each step in order and your changes will go smoothly.\n\n`;

  md += `### What Non-Technical Staff Can Safely Update\n`;
  md += `- **Page Text & Headlines**: Update descriptions, contact information, operating hours, and announcements.\n`;
  md += `- **Photos & Media**: Upload compressed banners, gallery photos, and downloadable PDF brochures.\n`;
  md += `- **Catalog or Product Content** (if your site has a catalog): Update item descriptions and replace feature images.\n`;
  md += `- **Customer Messages** (if your site uses a contact form): Read and export inbound inquiries.\n\n`;

  md += `### 🚫 The "DO NOT TOUCH" Red List Matrix\n`;
  if (usersChapter && settingsChapter) {
    md += `Users and Settings are not all-or-nothing. Chapter ${usersChapter} explains the user tasks you may do, and Chapter ${settingsChapter} explains the settings you may review. The rows below are the parts that stay off-limits to non-technical staff:\n\n`;
  } else {
    md += `Routine page and content updates are safe, while core system configuration requires extra care. The rows below are the parts that stay off-limits to non-technical staff:\n\n`;
  }
  md += `| Restricted Area | Why It Is Dangerous | What To Do Instead |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Plugins Menu** | Adding, updating, or deleting plugins can crash the site or break layout styling. | Contact Shinjiru Support for plugin updates. |\n`;
  md += `| **Appearance -> Themes** | Changing themes resets page layouts, styling, and navigation headers. | Do not touch. Theme structure is pre-configured. |\n`;
  md += `| **Settings -> Site Address, Permalinks, or Privacy Policy publication** | Changing a site address or permalink structure can break every link and search result; publishing an unapproved policy creates legal exposure. | ${
    settingsChapter
      ? `Review the screens in Chapter ${settingsChapter}, keep the current URLs, and ask Shinjiru before making any of these changes.`
      : `Keep the current URLs and ask Shinjiru Support before changing site addresses, permalinks, or policies.`
  } |\n`;
  md += `| **Custom Fields (ACF)** | Editing field definitions disconnects custom catalog data from page templates. | Fill in custom field data in individual posts only. |\n`;
  md += `| **Users -> Administrator roles, account deletion, or another person's password** | These changes can lock you out, remove access, or expose an account. | ${
    usersChapter
      ? `Add Editors, Authors, Contributors, or Subscribers in Chapter ${usersChapter}; ask Shinjiru for Administrator changes, deletions, or password resets.`
      : `Ask Shinjiru Support for new user accounts, Administrator role changes, deletions, or password resets.`
  } |\n\n`;

  md += `### 🛡️ 8 Golden Rules of Safe Editing\n`;
  md += `1. **Always Preview First**: Never click *Update* or *Publish* without reviewing your changes in *Preview* mode.\n`;
  md += `2. **Edit One Item at a Time**: Complete and verify one page before moving to the next.\n`;
  md += `3. **Paste as Plain Text**: When copying text from Microsoft Word, email, or other websites, always use \`Ctrl + Shift + V\` (or \`Cmd + Shift + V\`) to strip hidden fonts and formatting.\n`;
  md += `4. **Compress Images Before Upload**: Keep all uploaded images under 250 KB (use WebP or compressed JPG) to ensure lightning-fast mobile loading.\n`;
  md += `5. **Use Descriptive File Names**: Name files \`${exampleFileStem}-about-hero.jpg\` instead of \`IMG_9942.jpg\` for better Google SEO ranking.\n`;
  md += `6. **Fill in Alt Text**: Always provide a 3–5 word description in the *Alternative Text* field for every uploaded photo.\n`;
  md += `7. **Purge Site Cache After Updating**: If your site shows a cache purge button in the top admin bar, use it after an update. If there is no purge button, ask Shinjiru Support to clear the cache for you.\n`;
  md += `8. **Check in an Incognito / Private Window**: Always verify your final updates on both desktop and mobile in a fresh private browser tab.\n\n`;

  // 1b. Glossary — embedded within section 1
  md += `### Plain English Glossary\n\n`;
  md += `Before editing your site, learn these 10 key terms:\n\n`;
  md += `| WordPress Term | What It Actually Means |\n`;
  md += `| :--- | :--- |\n`;
  md += `| **Dashboard** | The main administrative control room that appears immediately after logging in. |\n`;
  md += `| **Left Sidebar** | The vertical navigation bar on the left side of your screen containing all section links. |\n`;
  md += `| **Page** | A permanent, static website page (e.g. *Home*, *About Us*, *Services*, *Contact*). |\n`;
  md += `| **Post** | A dynamic date-based news article, blog post, or company announcement. |\n`;
  md += `| **Media Library** | The central folder where all images, logos, PDF brochures, and graphics are stored. |\n`;
  md += `| **Draft** | A work-in-progress page saved privately inside WordPress that website visitors cannot see. |\n`;
  md += `| **Preview** | A temporary test view allowing you to see how your changes look on the live site before saving. |\n`;
  md += `| **Publish / Update** | The button that permanently saves your changes and makes them visible to the public. |\n`;
  md += `| **Elementor** | The visual drag-and-drop page builder used to edit all pages on this website. |\n`;
  md += `| **Trash** | The temporary holding bin for deleted items (similar to the Recycle Bin on your computer). |\n\n`;

  return md;
}

export interface LoginRenderArgs {
  cleanUrl: string;
  stepLogin?: ExecutedStep;
  renderScreenshot: (
    step?: ExecutedStep,
    captionTitle?: string,
    figureLabel?: string,
  ) => string;
  missingNote: string;
}

/** Renders the login instructions and the one-target login-card figure. */
export function renderLoginSection(args: LoginRenderArgs): string {
  const { cleanUrl, stepLogin, renderScreenshot, missingNote } = args;
  let md = `### Signing In to WordPress\n`;
  md += `Open your browser and sign in with the account Shinjiru provided:\n\n`;
  md += `1. Go to [\`${cleanUrl}/wp-admin/\`](${cleanUrl}/wp-admin/). WordPress shows the login card.\n`;
  md += `2. Type your username or email address in the **Username or Email Address** field [Username Field].\n`;
  md += `3. Type your password in the **Password** field [Password Field].\n`;
  md += `4. Tick **Remember Me** only on your own private computer, never on a shared one.\n`;
  md += `5. Click **Log In** [Log In Button]. If you forget your password, use **Lost your password?** below the card.\n\n`;
  md += `The screenshot below outlines the whole login card. The box is a helper — you still type in the two fields and click the button inside it:\n\n`;
  md +=
    renderScreenshot(stepLogin, "WordPress Login Portal", "1.1") ||
    missingNote;
  md += `*Tip: Never share your administrator password by email or chat. Use a password manager, and log out when you finish on a shared computer.*\n\n`;
  md += `Once you are signed in, you land on the Dashboard. The next chapter explains the two main navigation areas you will use every day.\n\n`;
  return md;
}

export function buildLoginStep(stepIndex: number): PlanStep {
  return {
    id: LOGIN_STEP_ID,
    stepNumber: stepIndex,
    sectionTitle: "1. Getting Started, Access & Safety",
    title: LOGIN_TITLE,
    instruction:
      "Type your username or email in the Username or Email Address field, type your password in the Password field, then click Log In to open the WordPress Dashboard.",
    urlPath: "wp-login.php",
    action: "navigate",
    targetSelector: "#loginform",
    highlightSelectors: ["#loginform"],
    labels: ["Login Form"],
    figureCaption: `Figure ${stepIndex} — WordPress Login Portal`,
    calloutNote:
      "The whole login card is outlined; type inside the two fields and click Log In. Never share the password.",
    preferPlanHighlights: true,
  };
}

export function isLoginStep(step: PlanStep): boolean {
  const haystack = `${step.id} ${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")}`;
  if (/elementor|dashboard|edit\.php|upload|post-new/i.test(haystack)) return false;
  return step.id === LOGIN_STEP_ID || /wp-login|login portal|login gateway|signing in/i.test(haystack);
}

/** Clear browser autofill so the login figure never shows the admin account. */
export async function prepareLoginStep(page: Page, _key: string): Promise<void> {
  await page
    .evaluate(() => {
      const user = document.querySelector("#user_login") as HTMLInputElement | null;
      const pass = document.querySelector("#user_pass") as HTMLInputElement | null;
      if (user) {
        user.value = "";
        user.setAttribute("value", "");
      }
      if (pass) {
        pass.value = "";
        pass.setAttribute("value", "");
      }
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    })
    .catch(() => undefined);
}

/** One box and one arrow around the whole login card. */
export async function annotateLoginStep(
  page: Page,
  _key: string,
): Promise<{ count: number; labels: string[] }> {
  const formCount = await page.locator("#loginform").count().catch(() => 0);
  if (formCount === 0) return { count: 0, labels: [] };
  return injectVisualAnnotations(page, {
    highlightSelectors: ["#loginform"],
    labels: ["Login Form"],
    calloutText: LOGIN_TITLE,
  });
}

export async function captureLoginScreenshot(
  page: Page,
  mask?: Locator[],
): Promise<Buffer | null> {
  try {
    return await page.screenshot({
      type: "png",
      fullPage: false,
      animations: "disabled",
      ...(mask && mask.length > 0 ? { mask, maskColor: "#64748b" } : {}),
      timeout: 12000,
    });
  } catch {
    try {
      await page.waitForTimeout(5000).catch(() => undefined);
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        timeout: 10000,
      });
    } catch {
      return null;
    }
  }
}

export async function restoreLoginStep(_page: Page, _key: string): Promise<void> {
  // Nothing to restore: the login page is left untouched.
}

export const section1: SectionModule = {
  id: "welcome",
  title: "Getting Started & Access",
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    return { steps: [buildLoginStep(startIndex)], nextIndex: startIndex + 1 };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isLoginStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isLoginStep(s.step));
  },
  guideTitle: "1. Getting Started, Access & Safety",
  tocLine: `- [1. Getting Started, Access & Safety](#1-getting-started-access--safety)`,
  takes: [{ key: "login", slot: "login", match: (s) => isLoginStep(s.step) }],
  renderGuide: (ctx, taken) => {
    const welcome = renderWelcomeSection({
      domain: ctx.domain,
      businessType: ctx.businessType,
      exampleFileStem: ctx.exampleFileStem,
      usersChapter: ctx.chapterByKey?.users,
      settingsChapter: ctx.chapterByKey?.settings,
    });
    const login = renderLoginSection({
      cleanUrl: ctx.cleanUrl,
      stepLogin: taken.login?.[0],
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    });
    return welcome + login;
  },
};
