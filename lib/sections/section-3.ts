import type { Locator, Page } from "playwright";
import type { PlanStep, SiteDiscoveryContext } from "../ai/planner";
import type { ExecutedStep } from "../ai/synthesizer";
import type { SectionModule } from "./types";
import { buildVisitSiteStep } from "./frontend-entry";

export const ENTRY_METHOD_A_TITLE = "WordPress Admin Bar — Site Name & Visit Site Shortcut";
export const ENTRY_METHOD_A_LABELS = ["Site Name", "Visit Site Shortcut"];

/** 3.1 figure identity: the Visit Site hover step, nothing else. */
export function isEntryMethodA(step: PlanStep): boolean {
  const h = `${step.urlPath} ${step.title} ${step.targetSelector || ""} ${(step.labels || []).join(" ")} ${(step.highlightSelectors || []).join(" ")}`;
  if (/elementor|wp-login|login/i.test(h)) return false;
  return /wp-admin-bar-site-name|wp-admin-bar-view-site|visit site|site name.*admin bar|admin bar.*site name/i.test(h);
}

export interface EntryMethodAAnnotationResult {
  count: number;
  labels: string[];
}

/**
 * Section 3 owns 3.1 end-to-end: hovers the site name to reveal the Visit
 * Site submenu, boxes the site name (1) and the revealed Visit Site link
 * (2) with fixed corner badges. No searching, so badge 2 can never drift to
 * "+ New" or down the page. Generic run-scan / visual-annotator is bypassed.
 */
export async function annotateEntryMethodA(page: Page): Promise<EntryMethodAAnnotationResult> {
  await page
    .hover("#wp-admin-bar-site-name > a, #wp-admin-bar-site-name")
    .catch(() => undefined);
  await page.waitForTimeout(350).catch(() => undefined);

  return page.evaluate(() => {
    // NOTE: flat loops only — nested named functions get __name-wrapped and
    // throw in the browser.
    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Force the Visit Site submenu open (headless hover can be flaky).
    const siteName = document.querySelector("#wp-admin-bar-site-name") as HTMLElement | null;
    if (siteName) {
      const subs = siteName.querySelectorAll(".ab-sub-wrapper, .ab-submenu, ul");
      for (let i = 0; i < subs.length; i++) {
        const sub = subs[i] as HTMLElement;
        sub.style.display = "block";
        sub.style.visibility = "visible";
        sub.style.opacity = "1";
      }
    }

    let nameBox = { left: 0, top: 0, width: 120, height: 32, right: 120, bottom: 32 };
    if (siteName) {
      const r = siteName.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        nameBox = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
      }
    }
    // First visible link inside the revealed dropdown = Visit Site.
    let visitBox = { left: 0, top: 32, width: 140, height: 28, right: 140, bottom: 60 };
    if (siteName) {
      const links = siteName.querySelectorAll("a");
      for (let i = 0; i < links.length; i++) {
        const a = links[i] as HTMLElement;
        if (a === siteName.querySelector("a")) continue;
        const style = window.getComputedStyle(a);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = a.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        visitBox = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
        break;
      }
    }

    const boxes = [nameBox, visitBox];
    const badgeLefts = [nameBox.right - 15, visitBox.right - 15];
    const badgeTops = [nameBox.top + 1, visitBox.top + 1];
    const badgeLabels = ["Site Name", "Visit Site Shortcut"];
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
      badge.style.fontSize = "16px";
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
      badge.textContent = `${i + 1}`;
      document.body.appendChild(badge);
      labels.push(badgeLabels[i]);
    }
    return { count: labels.length, labels };
  });
}

/**
 * Section 3 owns its 3.1 capture: viewport PNG with PII masking + retry.
 */
export async function captureEntryMethodAScreenshot(page: Page, mask?: Locator[]): Promise<Buffer | null> {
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
      return null;
    }
  }
}

export const section3: SectionModule = {
  id: "section-3",
  title: "Elementor Visual Builder Entry",
  buildSteps(ctx: SiteDiscoveryContext, startIndex: number) {
    const step = buildVisitSiteStep(startIndex, "3. Elementor Visual Builder");
    void ctx;
    return { steps: [step], nextIndex: startIndex + 1 };
  },
  ownsPlanStep(step: PlanStep): boolean {
    return isEntryMethodA(step);
  },
  findExecutedStep(steps: ExecutedStep[], usedIds: Set<string>): ExecutedStep | undefined {
    return steps.find((s) => !usedIds.has(s.step.id) && isEntryMethodA(s.step));
  },
};

export interface EntryMethodARenderArgs {
  domain: string;
  stepEntryMethodA?: ExecutedStep;
  renderScreenshot: (step?: ExecutedStep, captionTitle?: string) => string;
  missingNote: string;
}

/**
 * Renders 3.1 only: how to enter Elementor editing via Visit Site, then the
 * live-site toolbar's Edit with Elementor shortcut. Called after section-2
 * so the guide flows continuously.
 */
export function renderEntryMethodA(args: EntryMethodARenderArgs): string {
  const { domain, stepEntryMethodA, renderScreenshot, missingNote } = args;
  let md = `## 3. Elementor Visual Builder: What It Is & Two Entry Methods\n\n`;
  md += `**Elementor** is the visual page builder installed on ${domain}. Instead of writing HTML code, you click directly on any part of your page — text, images, buttons — and edit them visually in real time. No coding knowledge is needed.\n\n`;
  md += `There are two ways to open a page in Elementor:\n\n`;
  md += `### 3.1 Entry Method A: From the Live Website — "Edit with Elementor"\n`;
  md += `The easiest way to update an existing page is to first view your public website as a regular visitor:\n\n`;
  md += `1. Look at the black administrative toolbar across the top of your screen.\n`;
  md += `2. Hover your mouse cursor over your website name in the top-left corner.\n`;
  md += `3. In the dropdown menu that appears, click **Visit Site**.\n`;
  md += `4. Your browser will switch from the admin dashboard to your live public website.\n\n`;
  md += `Once you are viewing the live page while logged in as admin, the black toolbar stays visible across the top — click **Edit with Elementor** there to jump straight into editing that page.\n\n`;
  md += renderScreenshot(stepEntryMethodA, "WordPress Admin Bar — Site Name & Visit Site Shortcut") || missingNote;
  return md;
}
