import crypto from "crypto";
import type { Page } from "playwright";
import type { PlanStep } from "./planner";
import { callLlm, detectLlmConfig, extractJson, getLastLlmCallTelemetry, syncRuntimeAiEnv } from "./provider";
import { buildVisionMistakeChecklistForStep } from "./known-mistakes-ledger";
import { dismissBlockingModals } from "../sections/editor-recovery";
import { clearVisualAnnotations } from "../scans/visual-annotator";

const SOM_PROMPT_VERSION = "som-v8";
const VERIFY_PROMPT_VERSION = "verify-v4";
const somDecisionCache = new Map<string, { targetId: number; reason: string; updatedInstruction?: string }>();
const verifyDecisionCache = new Map<string, { ok: boolean; reason: string }>();
const SOM_CACHE_MAX = 500;

export interface VisionAnnotationResult {
  count: number;
  labels: string[];
  updatedInstruction?: string;
}

/**
 * Deterministic 0ms geometric sanity gate executed on every annotated page before screenshot capture.
 * Rejects off-screen boxes, tiny degenerate boxes, and accidental whole-screen modal/iframe wraps.
 */
export async function validateDrawnAnnotationOnPage(
  page: Page,
  planStep: PlanStep,
): Promise<{ valid: boolean; reason: string }> {
  const allowLargeCanvasFrame = planStep.id === "el1-canvas" || planStep.id === "section-1-login";
  return page
    .evaluate((allowLarge) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const boxes = document.querySelectorAll(".guidebook-annotation-box");
      if (boxes.length === 0) return { valid: false, reason: "no annotation box in DOM" };
      const badges = document.querySelectorAll(".guidebook-annotation-badge");
      for (let i = 0; i < boxes.length; i++) {
        const r = (boxes[i] as HTMLElement).getBoundingClientRect();
        if (r.width < 10 || r.height < 10) {
          return { valid: false, reason: `degenerate box (${Math.round(r.width)}x${Math.round(r.height)})` };
        }
        if (r.left < -8 || r.top < -8 || r.right > vw + 8 || r.bottom > vh + 8) {
          return {
            valid: false,
            reason: `box extends off-screen (${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)} vs ${vw}x${vh})`,
          };
        }
        if (!allowLarge && r.width * r.height > vw * vh * 0.78) {
          return {
            valid: false,
            reason: `box wraps ${Math.round(((r.width * r.height) / (vw * vh)) * 100)}% of viewport instead of specific control`,
          };
        }
        // ERR-001 hard guard: reject any pointer arrow drawn INSIDE the highlight box interior
        for (let bIdx = 0; bIdx < badges.length; bIdx++) {
          const ar = (badges[bIdx] as HTMLElement).getBoundingClientRect();
          const acx = (ar.left + ar.right) / 2;
          const acy = (ar.top + ar.bottom) / 2;
          if (r.width > 60 && r.height > 60 && acx > r.left + 10 && acx < r.right - 10 && acy > r.top + 10 && acy < r.bottom - 10) {
            return {
              valid: false,
              reason: `arrow drawn inside highlight box (${Math.round(acx)},${Math.round(acy)} inside ${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)})`,
            };
          }
        }
      }
      return { valid: true, reason: "ok" };
    }, allowLargeCanvasFrame)
    .catch(() => ({ valid: true, reason: "eval-skipped" }));
}

/**
 * Normalizes a 2D bounding box [ymin, xmin, ymax, xmax] into viewport pixel
 * coordinates regardless of whether the vision provider returned:
 * - 0..1 normalized floats
 * - 0..1000 Gemini-normalized integers
 * - raw pixel coordinates (> 1000)
 */
export function normalizeBoxToPixels(
  rawBox: [number, number, number, number],
  viewportWidth: number,
  viewportHeight: number,
): { left: number; top: number; width: number; height: number } | null {
  if (!Array.isArray(rawBox) || rawBox.length !== 4) return null;
  const nums = rawBox.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  let [ymin, xmin, ymax, xmax] = nums;
  const maxVal = Math.max(ymin, xmin, ymax, xmax);

  let top: number;
  let left: number;
  let bottom: number;
  let right: number;

  if (maxVal <= 1.0) {
    // 0..1 normalized coordinates
    top = Math.round(ymin * viewportHeight);
    left = Math.round(xmin * viewportWidth);
    bottom = Math.round(ymax * viewportHeight);
    right = Math.round(xmax * viewportWidth);
  } else if (maxVal <= 1000) {
    // 0..1000 standard Gemini normalized coordinates
    top = Math.round((ymin / 1000) * viewportHeight);
    left = Math.round((xmin / 1000) * viewportWidth);
    bottom = Math.round((ymax / 1000) * viewportHeight);
    right = Math.round((xmax / 1000) * viewportWidth);
  } else {
    // Raw pixel coordinates
    top = Math.round(ymin);
    left = Math.round(xmin);
    bottom = Math.round(ymax);
    right = Math.round(xmax);
  }

  // Ensure ordering
  if (bottom < top) [top, bottom] = [bottom, top];
  if (right < left) [left, right] = [right, left];

  // Clamp into viewport
  left = Math.max(2, Math.min(left, viewportWidth - 24));
  top = Math.max(2, Math.min(top, viewportHeight - 24));
  right = Math.max(left + 20, Math.min(right, viewportWidth - 2));
  bottom = Math.max(top + 20, Math.min(bottom, viewportHeight - 2));

  const width = right - left;
  const height = bottom - top;

  // Reject degenerate full-viewport boxes (>94% of screen area)
  if (width * height > viewportWidth * viewportHeight * 0.94) {
    return null;
  }

  return { left, top, width, height };
}

/**
 * Multimodal Vision AI fallback for Guidebook step annotation.
 * When CSS selectors produce zero boxes (due to unexpected WordPress/Elementor UI versions,
 * custom themes, or modal overlays), this function captures a viewport screenshot, sends it
 * through the configured Vision AI waterfall (Gemini -> Groq -> OpenRouter -> GitHub -> NVIDIA),
 * detects the target control's 2D bounding box, and renders a highlight box and pointer arrow.
 */
export async function fallbackVisualAnnotationWithVision(
  page: Page,
  planStep: PlanStep,
  stepNum: number,
): Promise<VisionAnnotationResult> {
  const config = detectLlmConfig({ vision: true });
  if (!config?.apiKey) {
    process.stdout.write(`[VISION-AI Step ${stepNum}] skipped: no LLM API key configured for vision\n`);
    return { count: 0, labels: [] };
  }

  // 1. Auto-dismiss any lingering modal or popup first
  await dismissBlockingModals(page, `vision-step-${stepNum}`).catch(() => false);

  try {
    // 2. Capture compact JPEG screenshot (fits within GitHub Models 8k token cap & Groq limits)
    const buffer = await page.screenshot({ type: "jpeg", quality: 70 });
    const base64Image = buffer.toString("base64");

    const prompt = `You are a high-precision computer vision UI automation model for WordPress & Elementor.
Goal: In this screenshot, locate the exact UI element described below:
- Step Title: "${planStep.title}"
- Instructions: "${planStep.instruction}"
- Expected Labels: ${(planStep.labels || []).join(", ") || planStep.title}

Instructions:
1. Examine the screenshot carefully. Look for icons (+, eye, save, hamburger, devices, navigator), buttons, input fields, tabs, or panels that correspond to this step.
2. If there is a blocking promotional popup / modal (e.g. Elementor AI, Welcome Guide, Notifications), and its close button or continue button is visible, return dismiss_coords [ymin, xmin, ymax, xmax].
3. Otherwise, return the bounding box coordinates [ymin, xmin, ymax, xmax] of the target element, normalized from 0 to 1000 (where [0, 0] is top-left, [1000, 1000] is bottom-right).

Respond ONLY with valid JSON matching one of these formats:
If element found:
{
  "found": true,
  "box_2d": [ymin, xmin, ymax, xmax],
  "label": "${planStep.labels?.[0] || planStep.title}",
  "confidence": 0.95
}
If blocking modal needs dismissal:
{
  "found": false,
  "dismiss_coords": [ymin, xmin, ymax, xmax],
  "reason": "blocking modal"
}
If completely not found:
{
  "found": false,
  "reason": "element not visible"
}`;

    const responseText = await callLlm(
      [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${base64Image}` } },
          ],
        },
      ],
      { temperature: 0.1, jsonMode: true, vision: true },
    );

    const parsed = extractJson<{
      found?: boolean;
      box_2d?: [number, number, number, number];
      dismiss_coords?: [number, number, number, number];
      label?: string;
      confidence?: number;
    }>(responseText);

    if (!parsed) {
      process.stdout.write(`[VISION-AI Step ${stepNum}] could not parse response: ${responseText.slice(0, 100)}\n`);
      return { count: 0, labels: [] };
    }

    const dims = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));

    // If modal dismissal was suggested:
    if (parsed.dismiss_coords && parsed.dismiss_coords.length === 4) {
      const dismissRect = normalizeBoxToPixels(parsed.dismiss_coords, dims.w, dims.h);
      if (dismissRect) {
        const clickX = Math.round(dismissRect.left + dismissRect.width / 2);
        const clickY = Math.round(dismissRect.top + dismissRect.height / 2);
        process.stdout.write(`[VISION-AI Step ${stepNum}] dismissing detected blocking modal at (${clickX}, ${clickY})\n`);
        await page.mouse.click(clickX, clickY).catch(() => undefined);
        await page.waitForTimeout(600);
        await dismissBlockingModals(page, `vision-retry-${stepNum}`).catch(() => false);
      }
    }

    if (parsed.found && parsed.box_2d && parsed.box_2d.length === 4) {
      const rect = normalizeBoxToPixels(parsed.box_2d, dims.w, dims.h);
      if (!rect) {
        process.stdout.write(`[VISION-AI Step ${stepNum}] rejected invalid/degenerate box: ${JSON.stringify(parsed.box_2d)}\n`);
        return { count: 0, labels: [] };
      }

      const label = parsed.label || planStep.labels?.[0] || planStep.title;

      const rendered = await page.evaluate(
        ({ left, top, width, height }) => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;

          const box = document.createElement("div");
          box.className = "guidebook-annotation-box";
          box.setAttribute(
            "style",
            "position:fixed;" +
              `top:${top}px;` +
              `left:${left}px;` +
              `width:${width}px;` +
              `height:${height}px;` +
              "border:2.5px solid #e11d48;border-radius:6px;" +
              "background-color:rgba(225, 29, 72, 0.08);" +
              "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
              "pointer-events:none;z-index:999999;",
          );
          document.body.appendChild(box);

          // Pointer arrow
          const ac = "#e11d48";
          const right = left + width;
          const bottom = top + height;
          const cx = Math.round((left + right) / 2);
          const cy = Math.round((top + bottom) / 2);
          const open =
            '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
          const close = "</svg>";
          let arrow = "";

          if (right + 104 <= vw - 4) {
            const ax = Math.round(right - 2);
            const ay = Math.max(4, Math.min(cy - 14, vh - 32));
            arrow =
              open +
              `left:${ax}px;top:${ay}px;width:100px;height:28px;">` +
              '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
              '<line x1="98" y1="14" x2="22" y2="14" stroke="' +
              ac +
              '" stroke-width="4" stroke-linecap="round"/>' +
              '<path d="M4,14 L22,5 L22,23 Z" fill="' +
              ac +
              '" stroke="#ffffff" stroke-width="2"/>' +
              close;
          } else if (left - 104 >= 4) {
            const ax = Math.round(left - 98);
            const ay = Math.max(4, Math.min(cy - 14, vh - 32));
            arrow =
              open +
              `left:${ax}px;top:${ay}px;width:100px;height:28px;">` +
              '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
              '<line x1="2" y1="14" x2="78" y2="14" stroke="' +
              ac +
              '" stroke-width="4" stroke-linecap="round"/>' +
              '<path d="M96,14 L78,5 L78,23 Z" fill="' +
              ac +
              '" stroke="#ffffff" stroke-width="2"/>' +
              close;
          } else if (bottom + 104 <= vh - 4) {
            const ax = Math.max(4, Math.min(cx - 14, vw - 32));
            const ay = Math.round(bottom - 2);
            arrow =
              open +
              `left:${ax}px;top:${ay}px;width:28px;height:100px;">` +
              '<line x1="14" y1="98" x2="14" y2="22" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
              '<line x1="14" y1="98" x2="14" y2="22" stroke="' +
              ac +
              '" stroke-width="4" stroke-linecap="round"/>' +
              '<path d="M14,4 L5,22 L23,22 Z" fill="' +
              ac +
              '" stroke="#ffffff" stroke-width="2"/>' +
              close;
          } else {
            const ax = Math.max(4, Math.min(cx - 14, vw - 32));
            const ay = Math.round(top - 98);
            arrow =
              open +
              `left:${ax}px;top:${ay}px;width:28px;height:100px;">` +
              '<line x1="14" y1="2" x2="14" y2="78" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
              '<line x1="14" y1="2" x2="14" y2="78" stroke="' +
              ac +
              '" stroke-width="4" stroke-linecap="round"/>' +
              '<path d="M14,96 L5,78 L23,78 Z" fill="' +
              ac +
              '" stroke="#ffffff" stroke-width="2"/>' +
              close;
          }

          if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
          return true;
        },
        rect,
      );

      if (rendered) {
        process.stdout.write(
          `[VISION-AI Step ${stepNum}] successfully located "${planStep.title}" via Multimodal Vision AI (${label})\n`,
        );
        return { count: 1, labels: [label] };
      }
    }
  } catch (err: any) {
    process.stdout.write(`[VISION-AI Step ${stepNum}] vision fallback error: ${err.message || err}\n`);
  }

  return { count: 0, labels: [] };
}

interface SomCandidate {
  id: number;
  tag: string;
  text: string;
  aria: string;
  elId: string;
  frame: "main" | "canvas-iframe";
  rect: { left: number; top: number; width: number; height: number };
}

async function drawHighlightBoxOnPage(
  page: Page,
  rect: { left: number; top: number; width: number; height: number },
): Promise<boolean> {
  return page.evaluate(({ left, top, width, height }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const existing = document.querySelectorAll(".guidebook-annotation-box, .guidebook-annotation-badge");
    for (let i = 0; i < existing.length; i++) existing[i].remove();

    let bLeft = left;
    let bTop = top;
    let bWidth = width;
    let bHeight = height;

    // ERR-001 guard: if all 4 sides lack room for an exterior arrow (full-canvas region),
    // inset the top edge so a clean exterior downward arrow fits strictly above the box.
    if (
      bLeft + bWidth + 104 > vw - 4 &&
      bLeft - 104 < 4 &&
      bTop + bHeight + 104 > vh - 4 &&
      bTop - 76 < 4 &&
      bHeight > 220
    ) {
      const shift = Math.min(76, Math.max(0, 80 - bTop));
      bTop += shift;
      bHeight -= shift;
    }

    const box = document.createElement("div");
    box.className = "guidebook-annotation-box";
    box.setAttribute(
      "style",
      "position:fixed;" +
        `top:${bTop}px;` +
        `left:${bLeft}px;` +
        `width:${bWidth}px;` +
        `height:${bHeight}px;` +
        "border:2.5px solid #e11d48;border-radius:6px;" +
        "background-color:rgba(225, 29, 72, 0.08);" +
        "box-shadow:0 0 0 1px #ffffff, 0 4px 14px rgba(0, 0, 0, 0.25);" +
        "pointer-events:none;z-index:999999;",
    );
    document.body.appendChild(box);

    const ac = "#e11d48";
    const right = bLeft + bWidth;
    const bottom = bTop + bHeight;
    const cx = Math.round((bLeft + right) / 2);
    const cy = Math.round((bTop + bottom) / 2);
    const open =
      '<svg xmlns="http://www.w3.org/2000/svg" class="guidebook-annotation-badge" style="position:fixed;overflow:visible;pointer-events:none;z-index:1000000;';
    const close = "</svg>";

    // Check if sibling buttons sit immediately to the right (ERR-007: e.g. 11.2 '+' next to folder/AI icons)
    let rightBlockedBySibling = false;
    const previewIframe = document.getElementById("elementor-preview-iframe") as HTMLIFrameElement | null;
    try {
      const iDoc = previewIframe && previewIframe.contentDocument ? previewIframe.contentDocument : null;
      const iRect = previewIframe ? previewIframe.getBoundingClientRect() : null;
      if (iDoc && iRect && bWidth <= 80 && bHeight <= 80) {
        const sibs = iDoc.querySelectorAll("button, [role='button'], .elementor-add-section-area-button");
        for (let s = 0; s < sibs.length; s++) {
          const sr = (sibs[s] as HTMLElement).getBoundingClientRect();
          if (sr.width < 8 || sr.height < 8) continue;
          const sx = iRect.left + sr.left;
          const sy = iRect.top + sr.top;
          if (sx >= right - 4 && sx <= right + 90 && Math.abs(sy + sr.height / 2 - cy) < 30) {
            rightBlockedBySibling = true;
            break;
          }
        }
      }
    } catch {
      // ignore
    }

    let arrow = "";
    if (!rightBlockedBySibling && right + 104 <= vw - 4) {
      const ax = Math.round(right + 2);
      const ay = Math.max(36, Math.min(cy - 14, vh - 32));
      arrow =
        open +
        `left:${ax}px;top:${ay}px;width:100px;height:28px;">` +
        '<line x1="98" y1="14" x2="22" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
        '<line x1="98" y1="14" x2="22" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M4,14 L22,5 L22,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' +
        close;
    } else if (bLeft - 104 >= 4 && (!rightBlockedBySibling || bLeft - 104 >= 310)) {
      const ax = Math.round(bLeft - 102);
      const ay = Math.max(36, Math.min(cy - 14, vh - 32));
      arrow =
        open +
        `left:${ax}px;top:${ay}px;width:100px;height:28px;">` +
        '<line x1="2" y1="14" x2="78" y2="14" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
        '<line x1="2" y1="14" x2="78" y2="14" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M96,14 L78,5 L78,23 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' +
        close;
    } else if (bTop - 76 >= 4) {
      const ax = Math.max(8, Math.min(cx - 14, vw - 36));
      const ay = Math.round(bTop - 74);
      arrow =
        open +
        `left:${ax}px;top:${ay}px;width:28px;height:72px;">` +
        '<line x1="14" y1="4" x2="14" y2="54" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
        '<line x1="14" y1="4" x2="14" y2="54" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M14,70 L5,52 L23,52 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' +
        close;
    } else if (bottom + 76 <= vh - 4) {
      const ax = Math.max(8, Math.min(cx - 14, vw - 36));
      const ay = Math.round(bottom + 2);
      arrow =
        open +
        `left:${ax}px;top:${ay}px;width:28px;height:72px;">` +
        '<line x1="14" y1="68" x2="14" y2="18" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>' +
        '<line x1="14" y1="68" x2="14" y2="18" stroke="' + ac + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M14,2 L5,20 L23,20 Z" fill="' + ac + '" stroke="#ffffff" stroke-width="2"/>' +
        close;
    }

    if (arrow) document.body.insertAdjacentHTML("beforeend", arrow);
    return true;
  }, rect);
}

/**
 * Set-of-Mark (SoM) Vision AI annotator.
 * Instead of asking the AI to guess pixel coordinates or relying on brittle CSS selectors:
 * 1. Playwright tags visible interactive controls & key panels with numbered badges [1], [2], ...
 * 2. Sends the tagged screenshot + chapter context to Vision AI (human-eye inspection).
 * 3. Vision AI picks the exact single tag number [N] (or a popup close button to dismiss).
 * 4. Playwright removes all temporary tags and draws a pixel-exact box + arrow on element [N].
 */
export async function annotateWithVisionSetOfMark(
  page: Page,
  planStep: PlanStep,
  stepNum: number,
  attempt = 0,
): Promise<VisionAnnotationResult> {
  await syncRuntimeAiEnv();
  const config = detectLlmConfig({ vision: true });
  if (!config?.apiKey) {
    process.stdout.write(`[VISION-SOM Step ${stepNum}] skipped: no LLM API key configured for vision\n`);
    return { count: 0, labels: [] };
  }

  await clearVisualAnnotations(page).catch(() => undefined);
  await dismissBlockingModals(page, `som-step-${stepNum}`).catch(() => false);

  const removeSomTags = async () => {
    await page
      .evaluate(() => {
        const overlays = document.querySelectorAll(".guidebook-som-tag");
        for (let i = 0; i < overlays.length; i++) overlays[i].remove();
      })
      .catch(() => undefined);
  };

  try {
    // 1. Tag visible UI controls & key regions with numbered badges [1..N]
    // NOTE: flat loops only — nested named functions get __name-wrapped by tsx and fail in browser
    const candidates: SomCandidate[] = await page.evaluate(() => {
      const oldTags = document.querySelectorAll(".guidebook-som-tag");
      for (let i = 0; i < oldTags.length; i++) oldTags[i].remove();
      const oldAttr = document.querySelectorAll("[data-som-id]");
      for (let i = 0; i < oldAttr.length; i++) oldAttr[i].removeAttribute("data-som-id");

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const navContainer = document.getElementById("elementor-navigator");
      const navBounds = navContainer ? navContainer.getBoundingClientRect() : null;
      const selectors = [
        // Priority Elementor & WordPress controls (Classic + v2/v4 Atomic Elements + Media Modal)
        "#elementor-panel-header-add-button",
        "#elementor-panel-header-menu-button",
        "#elementor-panel-footer-saver-preview",
        "#elementor-panel-footer-saver-publish",
        "#elementor-panel-footer-saver-options",
        "#elementor-panel-footer-responsive",
        "#elementor-panel-footer-navigator",
        "#elementor-panel-footer-history",
        "#elementor-panel-footer-settings",
        ".elementor-panel-footer-tool",
        ".elementor-panel-navigation-tab",
        "#elementor-panel-elements-search-input",
        "[data-library-element-type]",
        "#elementor-panel [draggable='true']",
        ".elementor-element-wrapper",
        "#menu-item-browse",
        ".media-router .media-menu-item",
        ".media-button-select",
        ".elementor-navigator__element__list-toggle",
        ".elementor-navigator__item",
        "#e-responsive-bar-switcher",
        "header [role='group']",
        "header button",
        "header [role='button']",
        "#wp-admin-bar-elementor_edit_page a",
        "#wp-admin-bar-elementor_edit a",
        "#wp-admin-bar-site-name a",
        ".page-title-action",
        "#the-list .edit_with_elementor a",
        // General visible interactive controls
        "button",
        "a[href]",
        "[role='button']",
        "[role='tab']",
        "input:not([type='hidden'])",
        "select",
        "textarea",
      ];

      const seen = new Set<Element>();
      const out: Array<{
        id: number;
        tag: string;
        text: string;
        aria: string;
        elId: string;
        frame: "main" | "canvas-iframe";
        rect: { left: number; top: number; width: number; height: number };
      }> = [];

      let nextId = 1;
      // Add a viewport-clamped composite "Widget Grid" region candidate whenever visible widget tiles exist in #elementor-panel
      const tileNodes = document.querySelectorAll(
        "#elementor-panel .elementor-element-wrapper, #elementor-panel [data-library-element-type], #elementor-panel [draggable='true']",
      );
      let gLeft = Infinity;
      let gTop = Infinity;
      let gRight = -Infinity;
      let gBottom = -Infinity;
      let visibleTiles = 0;
      for (let tIdx = 0; tIdx < tileNodes.length; tIdx++) {
        const tEl = tileNodes[tIdx] as HTMLElement;
        const ts = window.getComputedStyle(tEl);
        if (ts.display === "none" || ts.visibility === "hidden" || Number(ts.opacity) === 0) continue;
        const tr = tEl.getBoundingClientRect();
        if (tr.width < 28 || tr.height < 28) continue;
        if (tr.bottom <= 48 || tr.top >= vh - 24 || tr.right <= 4 || tr.left >= vw - 4) continue;
        const cTop = Math.max(48, Math.round(tr.top));
        const cBot = Math.min(vh - 12, Math.round(tr.bottom));
        if (cBot - cTop < 24) continue;
        visibleTiles++;
        if (tr.left < gLeft) gLeft = Math.max(4, Math.round(tr.left));
        if (cTop < gTop) gTop = cTop;
        if (tr.right > gRight) gRight = Math.min(vw - 4, Math.round(tr.right));
        if (cBot > gBottom) gBottom = cBot;
      }
      if (visibleTiles >= 2 && gRight > gLeft + 40 && gBottom > gTop + 40) {
        const gridId = nextId++;
        const badge = document.createElement("div");
        badge.className = "guidebook-som-tag";
        badge.textContent = String(gridId);
        badge.setAttribute(
          "style",
          "position:fixed;" +
            `left:${gLeft + 4}px;top:${gTop + 4}px;` +
            "background:#111827;color:#ffffff;border:2px solid #facc15;" +
            "font:700 11px/14px monospace;padding:1px 4px;border-radius:4px;" +
            "pointer-events:none;z-index:2147483647;box-shadow:0 1px 4px rgba(0,0,0,0.6);",
        );
        document.body.appendChild(badge);
        out.push({
          id: gridId,
          tag: "div",
          text: `Widget Grid (${visibleTiles} visible widget tiles)`,
          aria: "Widget Grid",
          elId: "elementor-panel-elements-grid-region",
          frame: "main",
          rect: { left: gLeft, top: gTop, width: gRight - gLeft, height: gBottom - gTop },
        });
      }

      for (let s = 0; s < selectors.length; s++) {
        if (nextId > 85) break;
        const nodes = document.querySelectorAll(selectors[s]);
        for (let i = 0; i < nodes.length; i++) {
          if (nextId > 85) break;
          const el = nodes[i] as HTMLElement;
          if (seen.has(el)) continue;
          seen.add(el);

          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
            continue;
          }

          const r = el.getBoundingClientRect();
          if (r.width < 12 || r.height < 12) continue;
          if (r.right <= 2 || r.bottom <= 2 || r.left >= vw - 2 || r.top >= vh - 8) continue;
          // Never tag giant modal/panel wrappers (>68% of screen); tag the specific controls inside them
          if (r.width * r.height > vw * vh * 0.68) continue;
          // Scrollport clip check: never tag off-screen rows inside #elementor-navigator
          if (navBounds && navContainer && navContainer.contains(el)) {
            if (r.top < navBounds.top + 14 || r.bottom > Math.min(navBounds.bottom - 4, vh - 12)) continue;
          }

          // Clamp rect into viewport
          const left = Math.max(2, Math.round(r.left));
          const top = Math.max(2, Math.round(r.top));
          const right = Math.min(vw - 2, Math.round(r.right));
          const bottom = Math.min(vh - 2, Math.round(r.bottom));
          const width = right - left;
          const height = bottom - top;
          if (width < 12 || height < 12) continue;

          // Occlusion check: skip controls hidden behind fixed bars or modals,
          // but never drop priority Elementor panel/footer controls or large preview containers
          const isPriorityElementorControl =
            el.id.startsWith("elementor-panel-") ||
            el.id === "elementor-preview" ||
            el.id === "elementor-navigator" ||
            el.id === "e-responsive-bar-switcher" ||
            el.classList.contains("elementor-panel-footer-tool") ||
            el.classList.contains("elementor-element-wrapper");
          if (!isPriorityElementorControl) {
            const hit = document.elementFromPoint(left + Math.floor(width / 2), top + Math.floor(height / 2));
            if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
              continue;
            }
          }

          // Skip near-identical overlapping boxes (keep first / higher-priority selector)
          let duplicate = false;
          for (let k = 0; k < out.length; k++) {
            const o = out[k].rect;
            if (
              Math.abs(o.left - left) <= 6 &&
              Math.abs(o.top - top) <= 6 &&
              Math.abs(o.width - width) <= 10 &&
              Math.abs(o.height - height) <= 10
            ) {
              duplicate = true;
              break;
            }
          }
          if (duplicate) continue;

          const id = nextId++;
          el.setAttribute("data-som-id", String(id));

          const rawText = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 45);
          const aria = (
            el.getAttribute("aria-label") ||
            el.getAttribute("title") ||
            el.getAttribute("data-tooltip") ||
            el.getAttribute("placeholder") ||
            ""
          )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 45);
          const elId = (el.id || "").slice(0, 45);

          // Draw crisp high-contrast numbered tag at element corner
          const badge = document.createElement("div");
          badge.className = "guidebook-som-tag";
          badge.textContent = String(id);
          const bx = Math.min(vw - 26, Math.max(2, left));
          const by = Math.min(vh - 20, Math.max(2, top));
          badge.setAttribute(
            "style",
            "position:fixed;" +
              `left:${bx}px;top:${by}px;` +
              "background:#111827;color:#ffffff;border:2px solid #facc15;" +
              "font:700 11px/14px monospace;padding:1px 4px;border-radius:4px;" +
              "pointer-events:none;z-index:2147483647;box-shadow:0 1px 4px rgba(0,0,0,0.6);",
          );
          document.body.appendChild(badge);

          out.push({
            id,
            tag: el.tagName.toLowerCase(),
            text: rawText,
            aria,
            elId,
            frame: "main",
            rect: { left, top, width, height },
          });
        }
      }

      // 1b. Traverse Elementor preview canvas iframe (#elementor-preview-iframe) so canvas widgets
      //     (headings, images, buttons, add-section controls) are also tagged with viewport-translated rects.
      const previewIframe = document.getElementById("elementor-preview-iframe") as HTMLIFrameElement | null;
      if (previewIframe) {
        try {
          const iDoc = previewIframe.contentDocument;
          const iRect = previewIframe.getBoundingClientRect();
          if (iDoc && iRect.width > 50 && iRect.height > 50) {
            const iframeSelectors = [
              "[data-el5btn='1']",
              "[data-el4hero='1']",
              "[data-el3hero='1']",
              "[data-el6-target]",
              ".elementor-editor-element-remove",
              ".elementor-editor-element-add",
              ".elementor-add-section-button",
              ".flex-preset-button",
              ".e-con-preset",
              ".elementor-preset",
              ".elementor-first-add .elementor-icon",
              ".elementor-first-add",
              ".elementor-editor-element-edit",
              ".elementor-editor-element-duplicate",
              "[data-element_type='section'][data-id]",
              "[data-element_type='container'][data-id]",
              ".elementor-widget-heading",
              ".elementor-widget-animated-headline",
              ".elementor-widget-image",
              ".elementor-widget-button",
              "[data-e-type*='button']",
              "a.elementor-button",
              "a[class*='btn']",
              "a[class*='button']",
              "h1, h2",
            ];
            const iSeen = new Set<Element>();
            for (let s = 0; s < iframeSelectors.length; s++) {
              if (nextId > 110) break;
              const nodes = iDoc.querySelectorAll(iframeSelectors[s]);
              for (let i = 0; i < nodes.length && i < 6; i++) {
                if (nextId > 110) break;
                const el = nodes[i] as HTMLElement;
                if (iSeen.has(el)) continue;
                iSeen.add(el);

                // Only tag section/container nodes that actually hold a large background hero image
                const elType = el.getAttribute("data-element_type") || "";
                if (elType === "section" || elType === "container") {
                  if (el.closest("header, footer, .elementor-location-header, .elementor-location-footer")) continue;
                  const iWin = previewIframe.contentWindow;
                  const bgImg = iWin ? (iWin.getComputedStyle(el).backgroundImage || "") : "";
                  if (bgImg === "none" || bgImg.indexOf("url(") === -1) continue;
                  const sr = el.getBoundingClientRect();
                  if (sr.width < 300 || sr.height < 200) continue;
                }

                const r = el.getBoundingClientRect();
                if (r.width < 14 || r.height < 14) continue;
                const left = Math.max(Math.round(iRect.left) + 2, Math.round(iRect.left + r.left));
                const top = Math.max(Math.round(iRect.top) + 2, Math.round(iRect.top + r.top));
                const right = Math.min(Math.round(iRect.right) - 2, Math.round(iRect.left + r.right));
                const bottom = Math.min(Math.round(iRect.bottom) - 2, Math.round(iRect.top + r.bottom));
                const width = right - left;
                const height = bottom - top;
                if (width < 14 || height < 14) continue;
                if (right <= 2 || bottom <= 2 || left >= vw - 2 || top >= vh - 2) continue;

                let duplicate = false;
                for (let k = 0; k < out.length; k++) {
                  const o = out[k].rect;
                  if (
                    Math.abs(o.left - left) <= 8 &&
                    Math.abs(o.top - top) <= 8 &&
                    Math.abs(o.width - width) <= 14 &&
                    Math.abs(o.height - height) <= 14
                  ) {
                    duplicate = true;
                    break;
                  }
                }
                if (duplicate) continue;

                const id = nextId++;
                const rawText = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 45);
                const aria = (
                  el.getAttribute("aria-label") ||
                  el.getAttribute("title") ||
                  el.getAttribute("data-widget_type") ||
                  ""
                )
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 45);

                const badge = document.createElement("div");
                badge.className = "guidebook-som-tag";
                badge.textContent = String(id);
                const bx = Math.min(vw - 26, Math.max(2, left));
                const by = Math.min(vh - 20, Math.max(2, top));
                badge.setAttribute(
                  "style",
                  "position:fixed;" +
                    `left:${bx}px;top:${by}px;` +
                    "background:#1e3a8a;color:#ffffff;border:2px solid #facc15;" +
                    "font:700 11px/14px monospace;padding:1px 4px;border-radius:4px;" +
                    "pointer-events:none;z-index:2147483647;box-shadow:0 1px 4px rgba(0,0,0,0.6);",
                );
                document.body.appendChild(badge);

                out.push({
                  id,
                  tag: el.tagName.toLowerCase(),
                  text: rawText,
                  aria,
                  elId: (el.id || "").slice(0, 45),
                  frame: "canvas-iframe",
                  rect: { left, top, width, height },
                });
              }
            }
          }
        } catch {
          // Cross-origin iframe — safely skip
        }
      }

      return out;
    });

    if (candidates.length === 0) {
      await removeSomTags();
      return { count: 0, labels: [] };
    }

    // 2. Capture screenshot WITH numbered badges so Vision AI sees them like a human eye
    const buffer = await page.screenshot({ type: "jpeg", quality: 72 });
    const base64Image = buffer.toString("base64");

    // 3. Remove numbered badges immediately so the page is clean again
    await removeSomTags();

    // 4. Check sha256 decision cache (keyed by screenshot + stepId + promptVersion + viewport)
    const cleanLabel = planStep.labels?.[0] || planStep.title;
    const viewport = page.viewportSize() || { width: 1440, height: 1000 };
    const shotHash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);
    const cacheKey = crypto
      .createHash("sha256")
      .update([shotHash, planStep.id, SOM_PROMPT_VERSION, `${viewport.width}x${viewport.height}`].join("|"))
      .digest("hex");

    // Keep all planned labels for multi-item group steps (e.g. Desktop + Tablet + Mobile)
    const resultLabels =
      planStep.labels && planStep.labels.length > 1 ? planStep.labels : [cleanLabel];
    const cached = somDecisionCache.get(cacheKey);
    if (cached) {
      const chosen = candidates.find((c) => c.id === cached.targetId);
      if (chosen) {
        const rendered = await drawHighlightBoxOnPage(page, chosen.rect);
        if (rendered) {
          process.stdout.write(
            `[VISION-SOM Step ${stepNum}] CACHE HIT tag [${chosen.id}] for "${planStep.title}" (0 tokens)\n`,
          );
          return { count: 1, labels: resultLabels, updatedInstruction: cached.updatedInstruction };
        }
      }
    }

    const catalogLines = candidates
      .map((c) => {
        const parts: string[] = [`[${c.id}] <${c.tag}>`];
        if (c.frame === "canvas-iframe") parts.push("(inside canvas)");
        if (c.aria) parts.push(`aria/title="${c.aria}"`);
        if (c.text) parts.push(`text="${c.text}"`);
        if (c.elId) parts.push(`id="#${c.elId}"`);
        parts.push(`(${c.rect.width}x${c.rect.height}px at ${c.rect.left},${c.rect.top})`);
        return parts.join(" ");
      })
      .join("\n");
    const mistakeChecklist = buildVisionMistakeChecklistForStep(planStep);
    const prompt = `You are a human-eye visual QA assistant for a WordPress & Elementor guidebook.
Look at this screenshot carefully. Each visible UI element has a yellow-bordered black numbered tag [1], [2], [3], etc.

CHAPTER & STEP CONTEXT:
- Chapter: "${planStep.sectionTitle}"
- Step Title: "${planStep.title}"
- Instruction shown to user: "${planStep.instruction}"
- Expected UI control to highlight: "${cleanLabel}"

${mistakeChecklist}

TAGGED ELEMENTS ON SCREEN:
${catalogLines}

YOUR JOB (do NOT calculate coordinates — ONLY pick a tag number):
1. Look at the screenshot with your own eyes and verify the right UI element is visible.
   - Note: Older/Classic Elementor uses a 9-dots grid icon in the black left panel header for "Add Element / Elements", and a bottom footer bar for Preview (eye icon), Responsive Mode, Navigator, History, and Update/Publish. Newer Elementor v2 uses a top bar with a "+" icon and eye icon. Match whichever version is actually shown on this screenshot!
2. If a promotional popup or modal is blocking the target control, return its close button tag as "dismissId".
3. Otherwise, pick the SINGLE best numbered tag [N] that accurately matches "${planStep.title}".
   - NEVER guess or substitute an unrelated control when the requested UI/dialog is missing from the screenshot (for example, never pick the top-bar "Add Element" '+' button when asked for a canvas section '+' tab, Flexbox layout dialog, or Select Your Structure tile). If the target is not genuinely visible, return {"found": false, "reason": "..."}.
4. STRICT visual-to-text accuracy check: Look closely at the exact icon/button you picked on the screenshot and compare it against "Instruction shown to user":
   - Does the static text say "+ button" when the screenshot actually shows a "9-dots grid icon" (or vice versa)?
   - Does the static text say "top-left" or "top-right" when the screenshot actually shows it in the "top-right of the left panel" or "bottom footer bar"?
   - If there is ANY mismatch in icon shape, button name, or screen location, you MUST provide "updatedInstruction" with a corrected 1–2 sentence instruction matching what is visibly shown (keep "[${cleanLabel}]" in brackets). NEVER include internal tag numbers like [7] or "tag [7]" in "updatedInstruction" — the reader does not see tag numbers. Only return null if both the icon shape AND location already match 100%.

Respond ONLY with valid JSON:
{"found": true, "targetId": 1, "reason": "short explanation", "updatedInstruction": "corrected sentence if icon/location differs, else null"}
or if a popup must be closed first:
{"found": false, "dismissId": 12, "reason": "closing blocking popup"}
or if not visible at all:
{"found": false, "reason": "why it is missing"}`;

    const responseText = await callLlm(
      [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${base64Image}` } },
          ],
        },
      ],
      { temperature: 0.1, jsonMode: true, vision: true },
    );

    const parsed = extractJson<{
      found?: boolean;
      targetId?: number;
      dismissId?: number;
      reason?: string;
      updatedInstruction?: string | null;
    }>(responseText);

    if (!parsed) {
      process.stdout.write(`[VISION-SOM Step ${stepNum}] could not parse AI response: ${responseText.slice(0, 120)}\n`);
      return { count: 0, labels: [] };
    }

    // Handle blocking popup dismissal + single retry
    if (parsed.dismissId && attempt === 0) {
      process.stdout.write(
        `[VISION-SOM Step ${stepNum}] AI detected blocking popup -> clicking tag [${parsed.dismissId}] (${parsed.reason || ""})\n`,
      );
      await page.locator(`[data-som-id="${parsed.dismissId}"]`).first().click({ timeout: 3000 }).catch(() => undefined);
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(600);
      return annotateWithVisionSetOfMark(page, planStep, stepNum, 1);
    }

    if (parsed.found && typeof parsed.targetId === "number") {
      const chosen = candidates.find((c) => c.id === parsed.targetId);
      if (!chosen) {
        process.stdout.write(`[VISION-SOM Step ${stepNum}] AI returned unknown tag [${parsed.targetId}]\n`);
        return { count: 0, labels: [] };
      }

      const rendered = await drawHighlightBoxOnPage(page, chosen.rect);
      if (rendered) {
        let updatedInstruction =
          typeof parsed.updatedInstruction === "string" && parsed.updatedInstruction.trim().length > 10
            ? parsed.updatedInstruction
                .trim()
                .replace(/\btag\s*\[\d+\]/gi, `[${cleanLabel}]`)
                .replace(/\[\d+\]/g, `[${cleanLabel}]`)
                .replace(new RegExp(`(\\[${cleanLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\s*){2,}`, "g"), `[${cleanLabel}] `)
                .trim()
            : undefined;
        // Deterministic copy sync for Classic Elementor vs v2 Top Bar controls (never relies on LLM remembering to rewrite)
        if (chosen.elId === "elementor-panel-header-add-button" && /\+\s*button/i.test(planStep.instruction)) {
          updatedInstruction =
            "Look at the 9-dots grid icon [Add Element] at the top-right of the left Elementor panel. Click it anytime to open the widgets panel and insert new content.";
        } else if (chosen.elId === "elementor-panel-footer-saver-preview" && /top-right/i.test(planStep.instruction)) {
          updatedInstruction =
            "Look at the eye icon [Preview Changes] in the bottom bar of the left Elementor panel. It opens your unsaved draft in a new tab.";
        }
        if (somDecisionCache.size >= SOM_CACHE_MAX) {
          const oldest = somDecisionCache.keys().next().value;
          if (oldest) somDecisionCache.delete(oldest);
        }
        somDecisionCache.set(cacheKey, {
          targetId: chosen.id,
          reason: parsed.reason || cleanLabel,
          updatedInstruction,
        });
        process.stdout.write(
          `[VISION-SOM Step ${stepNum}] AI picked tag [${chosen.id}] (${chosen.frame}) for "${planStep.title}" -> "${parsed.reason || cleanLabel}"${updatedInstruction ? ` | corrected copy: "${updatedInstruction}"` : ""}\n`,
        );
        return { count: 1, labels: resultLabels, updatedInstruction };
      }
    } else {
      process.stdout.write(
        `[VISION-SOM Step ${stepNum}] AI reported not found for "${planStep.title}": ${parsed.reason || "unknown"}\n`,
      );
    }
  } catch (err: any) {
    await removeSomTags();
    process.stdout.write(`[VISION-SOM Step ${stepNum}] error: ${err?.message || err}\n`);
  }

  return { count: 0, labels: [] };
}

/**
 * Vision AI Judge (Stage 2 verification after DOM annotation):
 * Inspects the already-annotated screenshot (with DOM red box + arrow drawn) and
 * checks if the arrow accurately points to the expected UI control, with no blank-space
 * arrow, no cut-off/off-screen bar, and no blocking popup.
 * Cached by sha256(screenshot | stepId | VERIFY_PROMPT_VERSION) to save tokens.
 */
export async function verifyAnnotationWithVision(
  page: Page,
  planStep: PlanStep,
  stepNum: number,
): Promise<{ ok: boolean; reason: string; provider?: string; model?: string; latencyMs?: number }> {
  await syncRuntimeAiEnv();
  const config = detectLlmConfig({ vision: true });
  if (!config?.apiKey) {
    return { ok: true, reason: "no vision API key configured" };
  }

  try {
    const buffer = await page.screenshot({ type: "jpeg", quality: 65 });
    const shotHash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);
    const cacheKey = crypto
      .createHash("sha256")
      .update([shotHash, planStep.id, VERIFY_PROMPT_VERSION].join("|"))
      .digest("hex");

    const cached = verifyDecisionCache.get(cacheKey);
    if (cached) {
      process.stdout.write(
        `[VISION-VERIFY Step ${stepNum}] CACHE HIT ok=${cached.ok} for "${planStep.title}" (0 tokens)\n`,
      );
      return cached;
    }

    const base64Image = buffer.toString("base64");
    const cleanLabel = (planStep.labels || []).join(" + ") || planStep.title;
    const mistakeChecklist = buildVisionMistakeChecklistForStep(planStep);
    const prompt = `You are a strict zero-hallucination visual QA inspector checking an annotated WordPress/Elementor guidebook screenshot.
A red highlight box and red pointer arrow have ALREADY been drawn on this screenshot.

STEP EXPECTATION:
- Chapter: "${planStep.sectionTitle}"
- Step Title: "${planStep.title}"
- Instruction: "${planStep.instruction}"
- Expected Highlighted Target: "${cleanLabel}"

${mistakeChecklist}

CHECK CAREFULLY:
1. Is the red box + red arrow clearly pointing at the ACTUAL target control/area described above, with the arrow sitting OUTSIDE the red box?
2. FAIL (ok: false) if:
   - The red arrow sits INSIDE the red highlight box or covers a website logo/headline, OR points at blank/empty space, OR crosses horizontally over the black WordPress top admin bar or adjacent toolbar circle icons.
   - The red box highlights the wrong button, wrong panel, or wrong page section (e.g. highlighting an inner "ABOUT US" image when step 9.1 says "Hero Image"; or highlighting empty space below a "+" circle button).
   - For Media Library steps (9.2 / 9.3): FAIL if the Media Library modal shows a blank white area or loading spinner with zero visible image thumbnails.
   - For Navigator steps: FAIL if "Expand a Section Row" highlights a row that is still collapsed with zero child rows visible, or if "Select a Widget from the Tree" wraps collapsed section rows while the left panel still shows Elements instead of widget settings.
   - An unclosed promotional card ("Atomic Elements — Activate now", "Accessible structure matters") or bottom snackbar ("You can enable the Atomic editor anytime") is visible.
3. PASS (ok: true) ONLY if the target state is genuinely loaded, promos are dismissed, the red box accurately frames the target, and the arrow points cleanly from outside.

Respond ONLY with valid JSON:
{"ok": true, "reason": "short 1-sentence reason"}`;

    const responseText = await callLlm(
      [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${base64Image}` } },
          ],
        },
      ],
      { temperature: 0.1, jsonMode: true, maxTokens: 1024, vision: true },
    );
    const tel = getLastLlmCallTelemetry();

    const parsed = extractJson<{ ok?: boolean; reason?: string }>(responseText);
    if (!parsed || typeof parsed.ok !== "boolean") {
      return { ok: true, reason: "verification response unreadable; keeping DOM box", provider: tel?.provider, model: tel?.model, latencyMs: tel?.latencyMs };
    }

    const verdict = {
      ok: parsed.ok,
      reason: (parsed.reason || "").trim() || (parsed.ok ? "verified" : "rejected"),
      provider: tel?.provider,
      model: tel?.model,
      latencyMs: tel?.latencyMs,
    };
    if (verifyDecisionCache.size >= SOM_CACHE_MAX) {
      const oldest = verifyDecisionCache.keys().next().value;
      if (oldest) verifyDecisionCache.delete(oldest);
    }
    verifyDecisionCache.set(cacheKey, verdict);
    process.stdout.write(
      `[VISION-VERIFY Step ${stepNum}] ok=${verdict.ok} via ${tel?.provider || "ai"}/${tel?.model || "?"} (${tel?.latencyMs ?? 0}ms) for "${planStep.title}" -> "${verdict.reason}"\n`,
    );
    return verdict;
  } catch (err: any) {
    process.stdout.write(
      `[VISION-VERIFY Step ${stepNum}] error (${(err?.message || String(err)).slice(0, 120)}); keeping DOM box\n`,
    );
    return { ok: true, reason: `verification error: ${(err?.message || String(err)).slice(0, 120)}` };
  }
}

export interface ResolvedPanelControl {
  selector: string;
  currentValue: string;
  label: string;
}

/**
 * AI-assisted Elementor left-panel input resolver.
 * Supports third-party widget packs (The Plus Addons, Jeg Kit, ElementsKit, Royal Addons,
 * Essential Addons, Crocoblock, Atomic v4) whose button/heading controls do not use
 * standard `input[data-setting='text']` or `input[data-setting='url']`.
 */
export async function aiSelectPanelInputControl(
  page: Page,
  role: "button-text" | "button-url" | "heading-text",
  expectedTextHint?: string,
): Promise<ResolvedPanelControl | null> {
  const attrVal = `ai-${role}`;
  const selector = `[data-guidebook-input="${attrVal}"]`;

  // 1. Collect all visible input/textarea controls inside #elementor-panel with their surrounding control titles
  const catalog = await page
    .evaluate(
      ({ attr }) => {
        const prev = document.querySelectorAll(`[data-guidebook-input="${attr}"]`);
        for (let i = 0; i < prev.length; i++) prev[i].removeAttribute("data-guidebook-input");
        const oldIdx = document.querySelectorAll("[data-gb-cand]");
        for (let i = 0; i < oldIdx.length; i++) oldIdx[i].removeAttribute("data-gb-cand");

        const panel = document.querySelector("#elementor-panel");
        if (!panel) return [];
        const inputs = panel.querySelectorAll(
          "input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='color']):not([type='number']):not([type='range']), textarea",
        );
        const out: Array<{
          idx: number;
          tag: string;
          type: string;
          setting: string;
          placeholder: string;
          label: string;
          value: string;
        }> = [];
        let next = 0;
        for (let i = 0; i < inputs.length; i++) {
          const el = inputs[i] as HTMLInputElement | HTMLTextAreaElement;
          if (el.id === "elementor-panel-elements-search-input") continue;
          const cs = window.getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 30 || r.height < 14) continue;

          let ctrlLabel = "";
          const fieldWrap = el.closest(".elementor-control, .MuiFormControl-root, [class*='control-field']") as HTMLElement | null;
          if (fieldWrap) {
            const titleEl = fieldWrap.querySelector(
              ".elementor-control-title, label, [class*='control-title'], .MuiFormLabel-root",
            ) as HTMLElement | null;
            if (titleEl) ctrlLabel = (titleEl.innerText || titleEl.textContent || "").replace(/\s+/g, " ").trim();
          }
          if (!ctrlLabel && el.getAttribute("aria-label")) {
            ctrlLabel = (el.getAttribute("aria-label") || "").trim();
          }
          el.setAttribute("data-gb-cand", String(next));
          out.push({
            idx: next++,
            tag: el.tagName.toLowerCase(),
            type: (el.getAttribute("type") || "text").toLowerCase(),
            setting: (el.getAttribute("data-setting") || el.getAttribute("name") || "").trim(),
            placeholder: (el.getAttribute("placeholder") || "").trim(),
            label: ctrlLabel.slice(0, 60),
            value: (el.value || "").slice(0, 80),
          });
        }
        return out;
      },
      { attr: attrVal },
    )
    .catch(() => []);

  if (catalog.length === 0) return null;

  // 2. Fast deterministic scoring across standard + third-party Elementor widget conventions
  let bestIdx = -1;
  let bestScore = -1;
  const hintLow = (expectedTextHint || "").trim().toLowerCase();

  for (const item of catalog) {
    const sLow = item.setting.toLowerCase();
    const lLow = item.label.toLowerCase();
    const pLow = item.placeholder.toLowerCase();
    const vLow = item.value.trim().toLowerCase();
    let score = 0;

    if (role === "button-url") {
      if (sLow === "url" || sLow.endsWith("_url") || sLow.includes("link")) score += 60;
      if (lLow === "link" || lLow === "url" || lLow.includes("button link") || lLow.includes("destination")) score += 50;
      if (pLow.includes("http") || pLow.includes("url") || pLow.includes("paste") || item.type === "url") score += 45;
      if (/^https?:\/\/|^\/|^#/.test(vLow)) score += 35;
      if (lLow.includes("hover") || lLow.includes("icon") || lLow.includes("id")) score -= 40;
    } else if (role === "button-text") {
      if (lLow.includes("hover") || sLow.includes("hover") || lLow.includes("id") || sLow === "_element_id" || lLow.includes("url") || lLow.includes("link") || pLow.includes("http")) {
        score -= 80;
      } else {
        if (sLow === "text" || sLow === "button_text" || sLow === "btn_text" || sLow.endsWith("_button_text") || sLow.endsWith("_btn_text") || sLow === "label") {
          score += 65;
        }
        if (lLow === "text" || lLow === "button text" || lLow === "label" || lLow === "title" || lLow === "button label") {
          score += 55;
        }
        if (hintLow && vLow === hintLow) score += 70;
        else if (hintLow && vLow && (vLow.includes(hintLow) || hintLow.includes(vLow))) score += 35;
      }
    } else if (role === "heading-text") {
      if (lLow.includes("link") || lLow.includes("url") || pLow.includes("http")) {
        score -= 80;
      } else {
        if (sLow === "title" || sLow.includes("heading") || sLow.includes("title")) score += 65;
        if (lLow === "title" || lLow.includes("heading") || lLow === "text") score += 55;
        if (hintLow && vLow && (vLow.includes(hintLow.slice(0, 20)) || hintLow.includes(vLow.slice(0, 20)))) score += 50;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = item.idx;
    }
  }

  // 3. When deterministic confidence is low (< 45) and an LLM API key is available, ask the LLM to pick the exact control
  if (bestScore < 45 && detectLlmConfig()?.apiKey) {
    try {
      const resp = await callLlm(
        [
          {
            role: "system",
            content:
              "You map Elementor sidebar form controls for automated WordPress documentation. Pick the single control index matching the requested role, or -1 if none match. Return JSON only.",
          },
          {
            role: "user",
            content: `Target role: "${role}"${expectedTextHint ? ` (current visible canvas text: "${expectedTextHint}")` : ""}
Visible #elementor-panel inputs:
${JSON.stringify(catalog, null, 2)}

Return JSON: {"idx": number, "reason": "short reason"}`,
          },
        ],
        { jsonMode: true, temperature: 0, maxTokens: 200 },
      );
      const parsed = extractJson<{ idx?: number }>(resp);
      if (parsed && typeof parsed.idx === "number" && catalog.some((c) => c.idx === parsed.idx)) {
        bestIdx = parsed.idx;
        bestScore = 50;
      }
    } catch {
      // keep heuristic result if any
    }
  }

  if (bestIdx < 0 || bestScore < 25) return null;
  const chosen = catalog.find((c) => c.idx === bestIdx);
  if (!chosen) return null;

  const marked = await page
    .evaluate(
      ({ idx, attr }) => {
        const el = document.querySelector(`[data-gb-cand="${idx}"]`) as HTMLElement | null;
        if (!el) return false;
        el.setAttribute("data-guidebook-input", attr);
        el.scrollIntoView({ block: "center", inline: "nearest" });
        return true;
      },
      { idx: bestIdx, attr: attrVal },
    )
    .catch(() => false);

  if (!marked) return null;
  return {
    selector,
    currentValue: chosen.value,
    label: chosen.label || chosen.setting || role,
  };
}

/**
 * Interactive Vision Set-of-Mark click helper for `prepare()` steps:
 * When CSS selectors cannot locate an Elementor handle, tree row, or preset tile
 * (due to custom theme headers or Elementor v4 UI changes), asks Vision AI to pick
 * the exact numbered element on screen and clicks its center coordinates.
 */
/**
 * Closed-Loop AI Playwright Teacher:
 * Tags interactive elements across both the main Elementor shell and `#elementor-preview-iframe`,
 * asks Vision AI (`gemini-2.5-flash` / primary vision model) which exact element advances the step,
 * and clicks the REAL DOM node directly (never raw `mouse.click(x, y)` coordinates that miss on scroll!).
 */
export async function aiClickTargetWithVision(
  page: Page,
  stepId: string,
  title: string,
  instruction: string,
  label: string,
): Promise<{
  clicked: boolean;
  rect?: { left: number; top: number; width: number; height: number };
  reason?: string;
  provider?: string;
  model?: string;
}> {
  if (typeof page.screenshot !== "function") return { clicked: false, reason: "mock page without screenshot" };
  await syncRuntimeAiEnv();
  const cfg = detectLlmConfig({ vision: true });
  if (!cfg?.apiKey) return { clicked: false, reason: "no vision API key configured" };

  await dismissBlockingModals(page, `ai-teach:${stepId}`).catch(() => false);

  const cleanupTeachTags = async () => {
    await page
      .evaluate(() => {
        const b = document.querySelectorAll(".guidebook-teach-badge");
        for (let i = 0; i < b.length; i++) b[i].remove();
        const a = document.querySelectorAll("[data-ai-teach-id]");
        for (let i = 0; i < a.length; i++) a[i].removeAttribute("data-ai-teach-id");
        const f = document.getElementById("elementor-preview-iframe") as HTMLIFrameElement | null;
        try {
          const iDoc = f && f.contentDocument ? f.contentDocument : null;
          if (iDoc) {
            const ia = iDoc.querySelectorAll("[data-ai-teach-id]");
            for (let i = 0; i < ia.length; i++) ia[i].removeAttribute("data-ai-teach-id");
          }
        } catch {
          // ignore
        }
      })
      .catch(() => undefined);
  };

  try {
    const items = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const out: Array<{
        id: number;
        frame: "main" | "iframe";
        tag: string;
        desc: string;
        rect: { left: number; top: number; width: number; height: number };
      }> = [];
      let nextId = 1;

      const mainSels =
        "button, [role='button'], [role='tab'], .media-menu-item, .elementor-navigator__element__list-toggle, .elementor-navigator__item, .elementor-control-media__preview, .elementor-control-media-area";
      const mNodes = document.querySelectorAll(mainSels);
      for (let i = 0; i < mNodes.length && nextId <= 65; i++) {
        const el = mNodes[i] as HTMLElement;
        const cs = window.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10 || r.width * r.height > vw * vh * 0.5) continue;
        if (r.right <= 4 || r.bottom <= 4 || r.left >= vw - 4 || r.top >= vh - 4) continue;
        const id = nextId++;
        el.setAttribute("data-ai-teach-id", String(id));
        const desc = (
          (el.getAttribute("aria-label") || el.getAttribute("title") || "") +
          " " +
          (el.innerText || "").replace(/\s+/g, " ").trim()
        )
          .trim()
          .slice(0, 60);
        const badge = document.createElement("div");
        badge.className = "guidebook-teach-badge";
        badge.textContent = String(id);
        badge.setAttribute(
          "style",
          `position:fixed;left:${Math.max(2, Math.round(r.left))}px;top:${Math.max(2, Math.round(r.top))}px;` +
            "background:#0f172a;color:#fff;border:2px solid #38bdf8;font:700 11px/14px monospace;padding:1px 4px;border-radius:4px;pointer-events:none;z-index:2147483647;",
        );
        document.body.appendChild(badge);
        out.push({
          id,
          frame: "main",
          tag: el.tagName.toLowerCase(),
          desc,
          rect: { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        });
      }

      const f = document.getElementById("elementor-preview-iframe") as HTMLIFrameElement | null;
      try {
        const iDoc = f && f.contentDocument ? f.contentDocument : null;
        const iRect = f ? f.getBoundingClientRect() : null;
        if (iDoc && iRect && iRect.width > 50) {
          const iSels =
            ".elementor-add-section-button, .elementor-editor-element-add, .flex-preset-button, .e-con-select-type__icons__icon, .e-con-preset, li.elementor-preset, .elementor-preset, .elementor-first-add, .elementor-editor-element-edit, .elementor-editor-element-remove, button, [role='button']";
          const iNodes = iDoc.querySelectorAll(iSels);
          for (let i = 0; i < iNodes.length && nextId <= 95; i++) {
            const el = iNodes[i] as HTMLElement;
            const iWin = f!.contentWindow;
            const cs = iWin ? iWin.getComputedStyle(el) : null;
            if (cs && (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 10 || r.height < 10) continue;
            const left = Math.round(iRect.left + r.left);
            const top = Math.round(iRect.top + r.top);
            if (left + r.width <= 4 || top + r.height <= 4 || left >= vw - 4 || top >= vh - 4) continue;
            const id = nextId++;
            el.setAttribute("data-ai-teach-id", String(id));
            const desc = (
              (el.getAttribute("aria-label") || el.getAttribute("title") || el.className.toString().slice(0, 40)) +
              " " +
              (el.innerText || "").replace(/\s+/g, " ").trim()
            )
              .trim()
              .slice(0, 65);
            const badge = document.createElement("div");
            badge.className = "guidebook-teach-badge";
            badge.textContent = String(id);
            badge.setAttribute(
              "style",
              `position:fixed;left:${Math.max(2, left)}px;top:${Math.max(2, top)}px;` +
                "background:#1e3a8a;color:#fff;border:2px solid #facc15;font:700 11px/14px monospace;padding:1px 4px;border-radius:4px;pointer-events:none;z-index:2147483647;",
            );
            document.body.appendChild(badge);
            out.push({
              id,
              frame: "iframe",
              tag: el.tagName.toLowerCase(),
              desc,
              rect: { left, top, width: Math.round(r.width), height: Math.round(r.height) },
            });
          }
        }
      } catch {
        // ignore
      }

      return out;
    });

    if (items.length === 0) {
      await cleanupTeachTags();
      return { clicked: false, reason: "zero interactive candidates visible" };
    }

    const shot = await page.screenshot({ type: "jpeg", quality: 68 });
    await page
      .evaluate(() => {
        const b = document.querySelectorAll(".guidebook-teach-badge");
        for (let i = 0; i < b.length; i++) b[i].remove();
      })
      .catch(() => undefined);

    const catalogText = items
      .map((it) => `[${it.id}] (${it.frame}) <${it.tag}> "${it.desc}" (${it.rect.width}x${it.rect.height} at ${it.rect.left},${it.rect.top})`)
      .join("\n");

    const reply = await callLlm(
      [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `You are an AI Teacher guiding Playwright inside WordPress/Elementor.
GOAL: "${title}" — ${instruction}
TARGET CONTROL: "${label}"

TAGGED INTERACTIVE ELEMENTS:
${catalogText}

Pick the SINGLE tag number [N] that Playwright must click on its real DOM element to achieve the goal (never guess unrelated toolbar buttons). If not visible, return {"found": false, "reason": "..."}.
Respond ONLY with JSON: {"found": true, "targetId": 1, "reason": "exact explanation"}`,
            },
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${shot.toString("base64")}` } },
          ],
        },
      ],
      { jsonMode: true, temperature: 0, maxTokens: 256, vision: true },
    );
    const tel = getLastLlmCallTelemetry();
    const parsed = extractJson<{ found?: boolean; targetId?: number; reason?: string }>(reply);
    if (!parsed?.found || typeof parsed.targetId !== "number") {
      await cleanupTeachTags();
      return { clicked: false, reason: parsed?.reason || "AI Teacher found no matching target", provider: tel?.provider, model: tel?.model };
    }

    const chosen = items.find((i) => i.id === parsed.targetId);
    if (!chosen) {
      await cleanupTeachTags();
      return { clicked: false, reason: `AI Teacher returned invalid tag ${parsed.targetId}`, provider: tel?.provider, model: tel?.model };
    }

    // Click the ACTUAL DOM node directly (immune to scroll drift!)
    const domClicked = await page.evaluate(
      ({ tid, inIframe }) => {
        if (inIframe) {
          const f = document.getElementById("elementor-preview-iframe") as HTMLIFrameElement | null;
          const doc = f && f.contentDocument ? f.contentDocument : null;
          const el = doc ? (doc.querySelector(`[data-ai-teach-id="${tid}"]`) as HTMLElement | null) : null;
          if (!el) return false;
          el.scrollIntoView({ behavior: "instant", block: "center" });
          if (typeof el.click === "function") el.click();
          else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          return true;
        }
        const el = document.querySelector(`[data-ai-teach-id="${tid}"]`) as HTMLElement | null;
        if (!el) return false;
        el.scrollIntoView({ behavior: "instant", block: "center" });
        if (typeof el.click === "function") el.click();
        else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        return true;
      },
      { tid: chosen.id, inIframe: chosen.frame === "iframe" },
    );

    await cleanupTeachTags();
    await page.waitForTimeout(600).catch(() => undefined);
    process.stdout.write(
      `[AI-TEACHER ${stepId}] clicked=${domClicked} tag=[${chosen.id}] (${chosen.desc}) via ${tel?.provider || "ai"}/${tel?.model || "?"}: ${parsed.reason || ""}\n`,
    );
    return {
      clicked: domClicked,
      rect: chosen.rect,
      reason: parsed.reason || chosen.desc,
      provider: tel?.provider,
      model: tel?.model,
    };
  } catch (err: any) {
    await cleanupTeachTags();
    return { clicked: false, reason: err?.message || String(err) };
  }
}
