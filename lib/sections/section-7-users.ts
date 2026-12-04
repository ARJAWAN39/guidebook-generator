import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import { dismissBlockingModals } from "./editor-recovery";
import type { SectionModule } from "./types";

/**
 * Section 7 Users & Roles — the Users list, search, the Add User form,
 * role selection, and the safety controls on the current user's profile
 * (section-7-users.ts).
 *
 * Every figure is pre-click: the box lands on the control the reader should
 * use next, or on the read-only region they should review. The scan never
 * creates, edits, deletes, or reassigns a user. The Add User form is shown
 * empty and is never submitted. The profile password and session controls
 * are shown closed and are never clicked.
 *
 * gx field check 2026-10-21 (WordPress 7.1.3, Astra):
 * - Users is `#menu-users > a`; the list table is `.wp-list-table.users`.
 * - The list's Add User button is `a.page-title-action[href*="user-new.php"]`
 *   (its label is "Add User", not "Add New User").
 * - The Add User form is `#createuser`; the role select is `#role`.
 * - Profile's display-name select is `#display_name`; the password button is
 *   `.wp-generate-pw` (there is no `#wp-generate-pw` id in this version);
 *   the session button is `#destroy-sessions`.
 * - The Users list and profile expose email addresses. The shared PII mask
 *   covers `.column-email`, email inputs, and the admin account menu; this
 *   module adds the same masks so a directly rendered figure is still safe.
 */

export const USERS_SECTION_TITLE = "18. Users & Roles";

const USERS_STEPS = [
  "open",
  "list",
  "search",
  "add",
  "form",
  "role",
  "profile",
  "password",
  "sessions",
] as const;

type UsersStepKey = (typeof USERS_STEPS)[number];

interface UsersStepMeta {
  key: UsersStepKey;
  title: string;
  heading: string;
  instruction: string;
  selector: string;
  label: string;
  callout: string;
  urlPath: string;
}

const USERS_STEP_META: UsersStepMeta[] = [
  {
    key: "open",
    title: "Users Menu",
    heading: "Open Users",
    instruction:
      "In the left admin menu, open Users [Users] to see the people who can sign in to the site and what each one is allowed to do.",
    selector: "#menu-users > a",
    label: "Users",
    callout:
      "Only Administrators see the Users menu. If it is missing, ask the site owner; do not sign in with someone else's account to look for it.",
    urlPath: "users.php",
  },
  {
    key: "list",
    title: "Users List",
    heading: "Review the Users List",
    instruction:
      "The Users list shows every account, its display name, email, role, and the number of posts it has authored. Review the role before changing anything.",
    selector: ".wp-list-table.users",
    label: "Users List",
    callout:
      "Usernames and email addresses identify real people. Do not share this screen or paste the list into a public document.",
    urlPath: "users.php",
  },
  {
    key: "search",
    title: "Search Users",
    heading: "Search for an Account",
    instruction:
      "Type a name, username, or email address into Search Users [Search Users] and press Enter to find one account.",
    selector: "#user-search-input",
    label: "Search Users",
    callout:
      "Search before you add someone. The person may already have an account under a different name or email address.",
    urlPath: "users.php",
  },
  {
    key: "add",
    title: "Add User",
    heading: "Open the Add User Form",
    instruction:
      "Click Add User [Add User] to open a blank account form. Nothing is created until you press Add User at the bottom of that form.",
    selector: 'a.page-title-action[href*="user-new.php"]',
    label: "Add User",
    callout:
      "Use one account per person. A shared login makes it impossible to know who changed what, and it cannot be safely handed over when someone leaves.",
    urlPath: "users.php",
  },
  {
    key: "form",
    title: "Add User Form",
    heading: "Fill In the New Account",
    instruction:
      "Enter a username, email address, and name. The username cannot be changed later, so choose a neutral, permanent form such as first initial plus surname.",
    selector: "#createuser",
    label: "Add User Form",
    callout:
      "The email address receives the account notification and password-reset links. Check it before creating the account; a typo can lock the person out.",
    urlPath: "user-new.php",
  },
  {
    key: "role",
    title: "User Role",
    heading: "Choose the User Role",
    instruction:
      "Choose the smallest role that lets the person do their job. Subscriber can only manage their own profile; Editor can manage all content; Administrator can change the whole site.",
    selector: "#role",
    label: "User Role",
    callout:
      "Role changes take effect immediately. Do not give Administrator to someone who only needs to edit pages.",
    urlPath: "user-new.php",
  },
  {
    key: "profile",
    title: "Display Name",
    heading: "Review Your Display Name",
    instruction:
      "Open your own Profile from the account menu or Users → Profile. Display Name is the public name shown next to posts and pages; it is not the login name.",
    selector: "#display_name",
    label: "Display Name",
    callout:
      "Changing your display name does not change your username or password. Use a real name or a consistent team name, never a shared login name.",
    urlPath: "profile.php",
  },
  {
    key: "password",
    title: "New Password",
    heading: "Set a New Password",
    instruction:
      "In Account Management, click Set New Password [New Password] to choose a new password. The button only reveals the password fields; it does not save them.",
    selector: ".wp-generate-pw",
    label: "New Password",
    callout:
      "Use a password manager and never send a password by email or chat. Changing your password does not sign out other devices.",
    urlPath: "profile.php",
  },
  {
    key: "sessions",
    title: "Log Out Everywhere Else",
    heading: "End Other Sessions",
    instruction:
      "Use Log Out Everywhere Else [Log Out Everywhere Else] if a phone or computer was lost, or if you think someone else is using your account.",
    selector: "#destroy-sessions",
    label: "Log Out Everywhere Else",
    callout:
      "This ends other sessions immediately. It does not change your password, so change the password too if you suspect misuse.",
    urlPath: "profile.php",
  },
];

/** True only for this module's own steps; older user plans stay unowned. */
export function isUsersStep(step: PlanStep): boolean {
  return step.id.startsWith("users-");
}

export function usersStepKeys(): UsersStepKey[] {
  return USERS_STEP_META.map((meta) => meta.key);
}

export const buildUsersSteps = (startIndex: number): { steps: PlanStep[]; nextIndex: number } => {
  let i = startIndex;
  const steps = USERS_STEP_META.map((meta) => {
    const step: PlanStep = {
      id: `users-${meta.key}`,
      stepNumber: i++,
      sectionTitle: USERS_SECTION_TITLE,
      title: meta.title,
      instruction: meta.instruction,
      urlPath: meta.urlPath,
      // Pre-click figures share an admin screen. "click" marks them exempt
      // from the scan's one-screen-per-signature dedupe; without
      // targetSelector the runner only navigates and prepares.
      action: "click",
      highlightSelectors: [meta.selector],
      labels: [meta.label],
      figureCaption: `Figure ${i} — ${meta.title}`,
      calloutNote: meta.callout,
      preferPlanHighlights: true,
    };
    // Keep the caption number aligned with the step number after i++.
    step.figureCaption = `Figure ${step.stepNumber} — ${meta.title}`;
    return step;
  });
  return { steps, nextIndex: i };
};

const usersDialogPages = new WeakSet<Page>();

function ensureUsersDialogHandler(page: Page): void {
  if (usersDialogPages.has(page)) return;
  usersDialogPages.add(page);
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      await dialog.accept().catch(() => undefined);
    } else {
      await dialog.dismiss().catch(() => undefined);
    }
  });
}

async function parkUsersMouse(page: Page): Promise<void> {
  await page.mouse.move(720, 500).catch(() => undefined);
  await page.waitForTimeout(250);
}

function adminBase(page: Page): string {
  try {
    return `${new URL(page.url()).origin}/wp-admin/`;
  } catch {
    return "/wp-admin/";
  }
}

function isUsersUrl(url: string): boolean {
  return /\/wp-admin\/users\.php(?:[?#]|$)/.test(url);
}

function isAddUserUrl(url: string): boolean {
  return /\/wp-admin\/user-new\.php(?:[?#]|$)/.test(url);
}

function isProfileUrl(url: string): boolean {
  return /\/wp-admin\/profile\.php(?:[?#]|$)/.test(url);
}

async function clearUsersTargets(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stale = document.querySelectorAll("[data-users-target]");
    for (let i = 0; i < stale.length; i++) stale[i].removeAttribute("data-users-target");
  }).catch(() => undefined);
}

async function clearUsersAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
  }).catch(() => undefined);
}

async function ensureAdminMenuUnfolded(page: Page): Promise<void> {
  const folded = await page.evaluate(() => document.body.classList.contains("folded")).catch(() => false);
  if (!folded) return;
  const collapse = page.locator("#collapse-menu").first();
  if (await collapse.isVisible().catch(() => false)) {
    await collapse.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

export async function waitForUsersStable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#wpadminbar");
    const menu = document.querySelector("#adminmenu");
    if (!bar || !menu) return false;
    return Boolean(
      document.querySelector("#the-list, #createuser, #your-profile, a.page-title-action"),
    );
  }, { timeout: 25000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

const USERS_CAPTURE_STYLE_ID = "guidebook-users-capture-style";

/**
 * Hide only page-level notices, never in-panel warnings or real errors.
 * Users and profile screens often carry plugin notices above the form; keeping
 * them would push the role select or account controls below the fold.
 */
async function cleanUsersChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = [
      ".wrap > .notice:not(.notice-error):not(.error),",
      ".wrap > .updated:not(.notice-error):not(.error),",
      "#wpbody-content > .notice:not(.notice-error):not(.error),",
      "#wpbody-content > .updated:not(.notice-error):not(.error) {",
      "  display: none !important;",
      "}",
    ].join("\n");
    document.head.appendChild(style);
  }, USERS_CAPTURE_STYLE_ID).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function restoreUsersChrome(page: Page): Promise<void> {
  await page.evaluate((styleId: string) => {
    const style = document.getElementById(styleId);
    if (style) style.remove();
  }, USERS_CAPTURE_STYLE_ID).catch(() => undefined);
}

/**
 * Keep the target below the 32px admin bar and above the bottom edge. A
 * target taller than the available window is aligned to the top; the
 * annotator then fails loud instead of drawing a clipped box.
 */
async function scrollUsersTargetIntoView(page: Page, stepKey: string): Promise<void> {
  await page.evaluate(({ key, topClearance, bottomClearance }: { key: string; topClearance: number; bottomClearance: number }) => {
    const el = document.querySelector(`[data-users-target="${key}"]`) as HTMLElement | null;
    if (!el) return;
    const topBoundary = topClearance;
    const bottomBoundary = window.innerHeight - bottomClearance;
    const available = bottomBoundary - topBoundary;
    if (available < 80) return;
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.height <= 240) {
      // Small controls (selects, buttons, menu links) read better near the
      // top than squeezed against the bottom edge. Large forms and tables
      // still use whichever edge needs the least movement.
      if (r.top < topBoundary || r.bottom > bottomBoundary) delta = r.top - topBoundary;
    } else if (r.height <= available) {
      if (r.top < topBoundary) delta = r.top - topBoundary;
      else if (r.bottom > bottomBoundary) delta = r.bottom - bottomBoundary;
    } else {
      delta = r.top - topBoundary;
    }
    if (Math.abs(delta) > 2) {
      window.scrollTo(0, Math.max(0, window.scrollY + delta));
    }
  }, { key: stepKey, topClearance: 72, bottomClearance: 24 }).catch(() => undefined);
  await page.waitForTimeout(350);
}

async function tagUsersTarget(
  page: Page,
  selector: string,
  key: string,
  exactText?: string,
): Promise<boolean> {
  return page.evaluate(({ sel, tag, exact }: { sel: string; tag: string; exact?: string }) => {
    const els = document.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement;
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (exact && text.toLowerCase() !== exact.toLowerCase()) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      el.setAttribute("data-users-target", tag);
      return true;
    }
    return false;
  }, { sel: selector, tag: key, exact: exactText }).catch(() => false);
}

async function goUsers(page: Page): Promise<boolean> {
  if (!isUsersUrl(page.url())) {
    await page.goto(new URL("users.php", adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForUsersStable(page);
  await cleanUsersChrome(page);
  await dismissBlockingModals(page).catch(() => undefined);
  const ok = (await page.locator("#the-list, .wp-list-table").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write("[section-7-users] Users screen did not expose a list table\n");
  return ok;
}

async function goAddUser(page: Page): Promise<boolean> {
  if (!isAddUserUrl(page.url())) {
    await page.goto(new URL("user-new.php", adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForUsersStable(page);
  await cleanUsersChrome(page);
  await dismissBlockingModals(page).catch(() => undefined);
  const ok = (await page.locator("#createuser").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write("[section-7-users] Add User screen did not expose #createuser\n");
  return ok;
}

async function goProfile(page: Page): Promise<boolean> {
  if (!isProfileUrl(page.url())) {
    await page.goto(new URL("profile.php", adminBase(page)).toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => undefined);
  }
  await waitForUsersStable(page);
  await cleanUsersChrome(page);
  await dismissBlockingModals(page).catch(() => undefined);
  const ok = (await page.locator("#your-profile").count().catch(() => 0)) > 0;
  if (!ok) process.stdout.write("[section-7-users] Profile screen did not expose #your-profile\n");
  return ok;
}

export async function prepareUsersStep(page: Page, stepKey: string): Promise<void> {
  ensureUsersDialogHandler(page);
  await waitForUsersStable(page);
  await parkUsersMouse(page);
  await clearUsersTargets(page);

  if (!USERS_STEPS.includes(stepKey as UsersStepKey)) {
    throw new Error(`section-7-users: unknown step "${stepKey}"`);
  }
  await cleanUsersChrome(page);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);

  if (stepKey === "open") {
    await goUsers(page);
    await ensureAdminMenuUnfolded(page);
    const tagged = await tagUsersTarget(page, "#menu-users > a", stepKey);
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Users menu link not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "list") {
    if (!(await goUsers(page))) return;
    const tagged =
      (await tagUsersTarget(page, ".wp-list-table.users", stepKey)) ||
      (await tagUsersTarget(page, ".wp-list-table", stepKey));
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Users list table not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "search") {
    if (!(await goUsers(page))) return;
    const tagged = await tagUsersTarget(page, "#user-search-input", stepKey);
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Search Users box not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "add") {
    if (!(await goUsers(page))) return;
    const tagged =
      (await tagUsersTarget(page, 'a.page-title-action[href*="user-new.php"]', stepKey)) ||
      (await tagUsersTarget(page, "a.page-title-action", stepKey));
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Add User button not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "form") {
    if (!(await goAddUser(page))) return;
    const tagged = await tagUsersTarget(page, "#createuser", stepKey);
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Add User form not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "role") {
    if (!(await goAddUser(page))) return;
    const tagged = await tagUsersTarget(page, "#role", stepKey);
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Role select not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "profile") {
    if (!(await goProfile(page))) return;
    const tagged = await tagUsersTarget(page, "#display_name", stepKey);
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Display Name select not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "password") {
    if (!(await goProfile(page))) return;
    const tagged =
      (await tagUsersTarget(page, ".wp-generate-pw", stepKey)) ||
      (await tagUsersTarget(page, "#password", stepKey));
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Set New Password button not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }

  if (stepKey === "sessions") {
    if (!(await goProfile(page))) return;
    // WordPress omits id="destroy-sessions" when only 1 session is active,
    // rendering a disabled <button> inside .destroy-sessions instead.
    const tagged =
      (await tagUsersTarget(page, "#destroy-sessions", stepKey)) ||
      (await tagUsersTarget(page, ".destroy-sessions button", stepKey)) ||
      (await tagUsersTarget(page, "#sessions button, .user-sessions-wrap button", stepKey));
    if (!tagged) process.stdout.write(`[section-7-users:prepare:${stepKey}] Log Out Everywhere Else button not found\n`);
    await scrollUsersTargetIntoView(page, stepKey);
    return;
  }
}

export interface UsersAnnotationResult {
  count: number;
  labels: string[];
}

interface UsersBox {
  x: number;
  y: number;
  width: number;
  height: number;
  safeBottom: number;
  belowRoom: number;
}

async function usersMeasure(page: Page, stepKey: string): Promise<UsersBox | null> {
  return page.evaluate((key: string) => {
    const el = document.querySelector('[data-users-target="' + key + '"]') as HTMLElement | null;
    if (!el) return null;
    let hidden = false;
    let cur: HTMLElement | null = el;
    for (let k = 0; k < 6 && cur; k++) {
      const cs = window.getComputedStyle(cur);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity === "" ? "1" : cs.opacity) < 0.05) {
        hidden = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (hidden) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;

    const safeBottom = window.innerHeight - 16;
    let belowBoundary = safeBottom;
    let sibling = el.nextElementSibling as HTMLElement | null;
    while (sibling) {
      const cs = window.getComputedStyle(sibling);
      const sr = sibling.getBoundingClientRect();
      if (
        cs.display !== "none" &&
        cs.visibility !== "hidden" &&
        sr.width > 1 &&
        sr.height > 1 &&
        sr.top >= r.bottom - 1
      ) {
        belowBoundary = Math.min(belowBoundary, sr.top);
        break;
      }
      sibling = sibling.nextElementSibling as HTMLElement | null;
    }

    return {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      safeBottom,
      belowRoom: Math.max(0, Math.round(belowBoundary - r.bottom)),
    };
  }, stepKey).catch(() => null);
}

type ArrowSide = "left" | "right" | "above" | "below";

/** Draw one red target box and one straight pointer, in the same visual
 * language as the other chapters. */
export async function annotateUsersStep(page: Page, stepKey: string): Promise<UsersAnnotationResult> {
  const labels: Record<string, string> = {
    open: "Users",
    list: "Users List",
    search: "Search Users",
    add: "Add User",
    form: "Add User Form",
    role: "User Role",
    profile: "Display Name",
    password: "New Password",
    sessions: "Log Out Everywhere Else",
  };
  const preferred: Record<string, ArrowSide> = {
    open: "right",
    list: "above",
    search: "above",
    add: "right",
    form: "below",
    role: "right",
    profile: "right",
    password: "right",
    sessions: "right",
  };
  const label = labels[stepKey];
  if (!label) throw new Error(`section-7-users: unknown step "${stepKey}"`);
  await clearUsersAnnotations(page);
  await scrollUsersTargetIntoView(page, stepKey);
  const hit = await usersMeasure(page, stepKey);
  if (!hit) {
    process.stdout.write(`[section-7-users:annotate:${stepKey}] target stamp missing or hidden\n`);
    return { count: 0, labels: [] };
  }
  const vp = page.viewportSize();
  const vw = vp?.width ?? 1440;
  const vh = vp?.height ?? 1000;
  const allowTallClamp = stepKey === "list" || stepKey === "form";
  const clampedLeft = Math.max(0, hit.x - 2);
  const clampedRight = Math.min(vw - 4, hit.x + hit.width + 2);
  const clampedTop = Math.max(36, hit.y - 2);
  const clampedBottom = Math.min(hit.safeBottom, hit.y + hit.height + 2);
  if (allowTallClamp) {
    if (clampedRight - clampedLeft < 100 || clampedBottom - clampedTop < 60) {
      process.stdout.write(
        `[section-7-users:annotate:${stepKey}] tall target unusable after clamp ` +
        `(left=${Math.round(clampedLeft)}, right=${Math.round(clampedRight)}, ` +
        `top=${Math.round(clampedTop)}, bottom=${Math.round(clampedBottom)})\n`,
      );
      return { count: 0, labels: [] };
    }
  } else if (
    hit.x < 0 ||
    hit.y < 32 ||
    hit.x + hit.width > vw ||
    hit.y + hit.height > hit.safeBottom
  ) {
    process.stdout.write(
      `[section-7-users:annotate:${stepKey}] target clipped after scroll ` +
      `(x=${Math.round(hit.x)}, y=${Math.round(hit.y)}, ` +
      `right=${Math.round(hit.x + hit.width)}, bottom=${Math.round(hit.y + hit.height)}, ` +
      `safeBottom=${Math.round(hit.safeBottom)})\n`,
    );
    return { count: 0, labels: [] };
  }

  const boxLeft = allowTallClamp ? clampedLeft : Math.max(0, hit.x - 2);
  const boxTop = allowTallClamp ? clampedTop : Math.max(0, hit.y - 2);
  const boxRight = allowTallClamp ? clampedRight : Math.min(vw, hit.x + hit.width + 2);
  const boxBottom = allowTallClamp ? clampedBottom : Math.min(vh, hit.y + hit.height + 2);
  const full = { left: boxLeft, top: boxTop, width: boxRight - boxLeft, height: boxBottom - boxTop };

  const gap = 6;
  const shortHorizontal = stepKey === "open" ? 18 : 60;
  const horizontalH = 24;
  const verticalW = 24;
  const verticalH = 20;
  const canRight = vw - boxRight >= shortHorizontal + gap + 4;
  const canLeft = boxLeft >= shortHorizontal + gap + 4;
  const canBelow = hit.belowRoom >= verticalH + gap + 4;
  const canAbove = boxTop >= 32 + verticalH + gap + 4;
  const fallback: ArrowSide[] = ["right", "left", "below", "above"];
  const order = [preferred[stepKey], ...fallback.filter((s) => s !== preferred[stepKey])];
  let side: ArrowSide = preferred[stepKey];
  for (const candidate of order) {
    if (candidate === "right" && canRight) { side = candidate; break; }
    if (candidate === "left" && canLeft) { side = candidate; break; }
    if (candidate === "below" && canBelow) { side = candidate; break; }
    if (candidate === "above" && canAbove) { side = candidate; break; }
  }

  const aw = side === "left" || side === "right" ? shortHorizontal : verticalW;
  const ah = side === "left" || side === "right" ? horizontalH : verticalH;
  const centerX = (boxLeft + boxRight) / 2;
  const centerY = (boxTop + boxBottom) / 2;
  let ax = 0;
  let ay = 0;
  if (side === "right") {
    ax = boxRight + gap;
    ay = centerY - ah / 2;
  } else if (side === "left") {
    ax = boxLeft - gap - aw;
    ay = centerY - ah / 2;
  } else if (side === "above") {
    ax = centerX - aw / 2;
    ay = boxTop - gap - ah;
  } else {
    ax = centerX - aw / 2;
    ay = boxBottom + gap;
  }
  ax = Math.max(4, Math.min(ax, vw - aw - 4));
  ay = Math.max(4, Math.min(ay, vh - ah - 4));

  await page.evaluate(({ b, a, dir }: { b: { left: number; top: number; width: number; height: number }; a: { x: number; y: number; w: number; h: number }; dir: string }) => {
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();
    const boxEl = document.createElement("div");
    boxEl.className = "guidebook-annotation-box";
    boxEl.setAttribute("style", "position:fixed;box-sizing:border-box;top:" + Math.round(b.top) + "px;left:" + Math.round(b.left) + "px;width:" + Math.round(b.width) + "px;height:" + Math.round(b.height) + "px;border:2.5px solid #e11d48;border-radius:6px;background-color:rgba(225, 29, 72, 0.08);box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);pointer-events:none;z-index:999999;");
    document.body.appendChild(boxEl);

    const ac = "#e11d48";
    const open = '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";
    const aw = Math.round(a.w);
    const ah = Math.round(a.h);
    const cx = aw / 2;
    const cy = ah / 2;
    const neck = Math.max(8, Math.min(aw - 4, 16));
    let arrow = "";
    if (dir === "right") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + (aw - 2) + '" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M2,' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "left") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="2" y1="' + cy + '" x2="' + neck + '" y2="' + cy + '" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + (aw - 2) + ',' + cy + ' L' + neck + ',' + (cy - 7) + ' L' + neck + ',' + (cy + 7) + ' Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else if (dir === "above") {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="2" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',' + (ah - 2) + ' L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    } else {
      arrow = open + "left:" + Math.round(a.x) + "px;top:" + Math.round(a.y) + "px;width:" + aw + "px;height:" + ah + 'px;">'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>'
        + '<line x1="' + cx + '" y1="' + (ah - 2) + '" x2="' + cx + '" y2="10" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M' + cx + ',2 L' + (cx - 7) + ',10 L' + (cx + 7) + ',10 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' + close;
    }
    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
  }, { b: full, a: { x: ax, y: ay, w: aw, h: ah }, dir: side });

  return { count: 1, labels: [label] };
}

/** Mask the admin account menu and every email address. No account data is
 * changed; masking is applied only to the screenshot. */
export async function captureUsersScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
  const masks: Locator[] = [...(mask ?? [])];
  const account = page.locator("#wp-admin-bar-my-account");
  if (await account.count().catch(() => 0)) masks.push(account);
  const emails = page.locator("#the-list .column-email, #email, .user-profile-email");
  if (await emails.count().catch(() => 0)) masks.push(emails);

  // WordPress pre-fills the Add User form with a generated password in a
  // *text* input, so the shared `input[type="password"]` mask does not cover
  // it. Mask the whole password widget (field, Hide button, strength meter)
  // and the individual fields as a fallback. Hidden profile controls are
  // skipped by :visible so the closed profile figure stays clean.
  for (const selector of [
    ".wp-pwd",
    "#pass1",
    "#pass2",
    "#pass1-text",
    "#pass-strength-result",
    ".wp-hide-pw",
  ]) {
    const locator = page.locator(`${selector}:visible`);
    if (await locator.count().catch(() => 0)) masks.push(locator);
  }

  // The profile's Display Name select and Username input can contain the
  // account login (`admin@example.com`). Mask both on profile.php (never on
  // the blank Add User form) rather than publishing a username.
  const displayName = page.locator("#display_name, #your-profile #user_login");
  if (await displayName.count().catch(() => 0)) masks.push(displayName);

  const attempts = [15000, 10000, 8000];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled",
        ...(masks.length > 0 ? { mask: masks, maskColor: "#64748b" } : {}),
        timeout: attempts[i],
      });
    } catch {
      await page.waitForTimeout(1000).catch(() => undefined);
    }
  }
  return null;
}

/** Clear marks and page-level notice hiding. Nothing is reverted because no
 * account was created, edited, deleted, or reassigned. */
export async function restoreUsersStep(page: Page, stepKey: string): Promise<void> {
  await clearUsersTargets(page);
  await clearUsersAnnotations(page);
  await restoreUsersChrome(page);
  await parkUsersMouse(page);
  if (stepKey === "password" || stepKey === "sessions") {
    process.stdout.write(`[section-7-users:restore:${stepKey}] closed profile controls; no account change saved\n`);
  }
}

export interface UsersRenderArgs {
  steps: ExecutedStep[];
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string, figureLabel?: string) => string;
  missingNote: string;
}

export function renderUsersSection(args: UsersRenderArgs): string {
  const { steps, renderScreenshot, missingNote } = args;
  const byId = new Map(steps.map((s) => [s.step.id, s]));
  let md = `## 18. Users & Roles\n\n`;
  md += `WordPress separates a person's login from their permissions. A user account is the identity that signs in; a role is the set of things that account may do. Give every person their own account and the smallest role that lets them do the job.\n\n`;
  md += `> Account changes take effect immediately. Review the username, email, display name, and role before you create or update an account. The Add User form starts empty; nothing is submitted until you complete it and click Add New User.\n\n`;
  md += `**Account versus role.** The account is the username, email address, and password. The role is the permission set attached to that account. Changing a role changes what the person can do immediately; it does not change their password or display name. Deleting an account is a separate, destructive action that also affects the content the person authored.\n\n`;
  md += `**Who should have access.** Give access only to people who need to work on the site. Use one account per person, never a shared login. Keep at least two trusted Administrators so a lost password cannot lock the site out. If a person leaves, remove their access on the same day.\n\n`;
  md += `**The roles at a glance.**\n\n`;
  md += `| Role | Can manage | Use for |\n`;
  md += `| --- | --- | --- |\n`;
  md += `| **Administrator** | Everything: content, media, users, plugins, themes, and settings | Site owner or developer only |\n`;
  md += `| **Editor** | All posts and pages, categories, comments, and media | Senior content manager |\n`;
  md += `| **Author** | Their own posts, publishing, and media uploads | Writer |\n`;
  md += `| **Contributor** | Their own drafts and submissions for review; cannot publish or upload | Guest writer |\n`;
  md += `| **Subscriber** | Their own profile only | Newsletter or read-only access |\n\n`;
  md += `WooCommerce and other plugins can add roles such as **Customer** or **Shop Manager**. Use the role that matches the job, and ask the developer if a role is unfamiliar. Do not grant a stronger core role to work around a plugin role.\n\n`;
  md += `**Before you add or change an account.** Confirm the person's name, email address, and job. Search the Users list first; the person may already have an account. Decide the smallest role that lets them work, and check that the email address is one they can open. Do not create an account for a generic team name or a shared inbox unless the owner has approved it.\n\n`;

  for (let i = 0; i < USERS_STEP_META.length; i++) {
    const meta = USERS_STEP_META[i];
    const step = byId.get(`users-${meta.key}`);
    md += `### 18.${i + 1} ${meta.heading}\n`;
    md += `${step?.step.instruction || meta.instruction}\n\n`;
    md += renderScreenshot(step, meta.title, `18.${i + 1}`) || missingNote;
  }

  md += `**Before you create the account.** Check the username, email, display name, and role one more time. The username cannot be changed later. The email address controls the activation message and future password resets. Leave **Send User Notification** selected so the person chooses their own password; never send a password by email or chat.\n\n`;
  md += `**The users red list.** Do not press **Delete** until you have decided what should happen to the person's content; WordPress can attribute it to another user. Do not change your own role away from Administrator unless another Administrator can restore it. Do not create an account with an email address you cannot access. Do not share an Administrator login, and do not create an **Application Password** unless an integration specifically needs one. Do not press **Log Out Everywhere Else** unless you intend to end other sessions.\n\n`;
  md += `**Do's and don'ts.**\n\n`;
  md += `- Do give every person their own account and the smallest role that works.\n`;
  md += `- Do search the Users list before creating a second account.\n`;
  md += `- Do keep at least two trusted Administrators.\n`;
  md += `- Do review roles when someone changes jobs or leaves.\n`;
  md += `- Don't share the Administrator password or use a shared "admin" login.\n`;
  md += `- Don't give Administrator to a content editor just to make a menu appear.\n`;
  md += `- Don't delete a user before reassigning their content.\n`;
  md += `- Don't create Application Passwords for normal day-to-day sign-in.\n\n`;
  md += `**If something looks wrong.** If someone cannot sign in, use **Lost your password?** on the login page instead of creating a duplicate account. If a changed email address is not active yet, ask the person to confirm the message sent to the new address. If a role is wrong, change the role and ask the person to sign in again. If an account may be compromised, change the password, use **Log Out Everywhere Else**, and tell the site owner; do not delete the account before preserving evidence. If a new user does not receive the notification, check the email address and the spam folder, then use the password-reset link.\n\n`;
  md += `**Users are not content.** Change page text, images, and menus in Pages, Media, or Appearance, not here. Use the profile screen to change your own display name or password, and use Users to manage other people's access. Do not edit a user's email address to change a page byline; update the display name instead.\n\n`;
  md += `**After a change.** Confirm the role in the Users list, ask the person to sign in, and check that they can open one page they need. Write down who was added or changed and why. If a role change does not appear, sign out and back in, then check the Users list again. If the site locks you out, contact Shinjiru Technology support instead of creating another Administrator account.\n\n`;
  return md;
}

export const usersSection: SectionModule = {
  id: "section-7-users",
  title: "Users & Roles",
  guideTitle: "18. Users & Roles",
  tocLine: `- [18. Users & Roles](#18-users--roles)`,
  takes: [{ key: "steps", slot: "users", match: (s) => isUsersStep(s.step), many: true }],
  renderGuide: (ctx, taken) =>
    renderUsersSection({
      steps: taken.steps || [],
      renderScreenshot: ctx.renderScreenshot,
      missingNote: ctx.missingNote,
    }),
  buildSteps(_ctx: SiteDiscoveryContext, startIndex: number) {
    const { steps } = buildUsersSteps(startIndex);
    return { steps, nextIndex: startIndex + steps.length };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isUsersStep(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isUsersStep(s.step));
  },
};
