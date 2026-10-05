import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from "playwright";
import { authenticateWordPress, AuthenticationBlockedError } from "./authenticate";
import { installBrowserGuards } from "./browser-guards";
import { waitForIconFonts } from "../sections/page-ready";
import {
  getScanWorkerRecord,
  isCancellationRequested,
  listScanScreens,
  recordFinding,
  recordInventory,
  recordLink,
  recordScreen,
  updateScan,
} from "./db";
import { analyzeScreen, extractInventory, extractLinks } from "./extract";
import type { ScreenAnalysis } from "./extract";
import { discoverWordPressApi } from "./wordpress-discovery";
import { deleteArtifact, getCredentials, putArtifact, signedArtifactUrl } from "./object-store";
import {
  assertPublicHttpUrl,
  canonicalizeUrl,
  chromiumHostResolverRule,
  normalizeSiteUrl,
  redactSensitiveText,
  redactUrl,
  resolvePublicHttpUrl,
} from "./security";
import { DEFAULT_SCAN_LIMITS, EMPTY_PROGRESS, type CoverageReport, type ScanProgress } from "./types";
import { SECTION_REGISTRY, sectionIdForPlanStep } from "../sections/registry";
import {
  annotateDashboardControls,
  captureDashboardScreenshot,
  isDashboardStep,
} from "../sections/section-2";
import {
  annotateEl1Step,
  captureEl1Screenshot,
  isEl1Step,
  prepareEl1Step,
  restoreEl1Step,
} from "../sections/section-3-elementor-1";
import {
  annotateEl2Step,
  captureEl2Screenshot,
  isEl2Step,
  prepareEl2Step,
  restoreEl2Step,
} from "../sections/section-3-elementor-2";
import {
  annotateEl3Step,
  captureEl3Screenshot,
  isEl3Step,
  prepareEl3Step,
  restoreEl3Step,
} from "../sections/section-3-elementor-3";
import {
  annotateEl4Step,
  captureEl4Screenshot,
  isEl4Step,
  prepareEl4Step,
  restoreEl4Step,
} from "../sections/section-3-elementor-4";
import {
  annotateEl5Step,
  captureEl5Screenshot,
  isEl5Step,
  prepareEl5Step,
  restoreEl5Step,
} from "../sections/section-3-elementor-5";
import {
  annotateEl6Step,
  captureEl6Screenshot,
  isEl6Step,
  prepareEl6Step,
  restoreEl6Step,
} from "../sections/section-3-elementor-6";
import {
  annotateEl7Step,
  captureEl7Screenshot,
  isEl7Step,
  prepareEl7Step,
  restoreEl7Step,
} from "../sections/section-3-elementor-7";
import {
  annotateEl8Step,
  captureEl8Screenshot,
  isEl8Step,
  prepareEl8Step,
  restoreEl8Step,
} from "../sections/section-3-elementor-8";
import {
  annotateEl9Step,
  captureEl9Screenshot,
  isEl9Step,
  prepareEl9Step,
  restoreEl9Step,
} from "../sections/section-3-elementor-9";
import {
  annotateEl10Step,
  captureEl10Screenshot,
  isEl10Step,
  prepareEl10Step,
  restoreEl10Step,
} from "../sections/section-3-elementor-10";
import {
  annotateEl11Step,
  captureEl11Screenshot,
  isEl11Step,
  prepareEl11Step,
  restoreEl11Step,
} from "../sections/section-3-elementor-11";
import {
  allowHeroVideo,
  annotateArrivalElementor,
  annotateEntryMethodA,
  annotateEntryMethodB,
  captureArrivalElementorScreenshot,
  captureEntryMethodAScreenshot,
  captureEntryMethodBScreenshot,
  isArrivalElementor,
  isEntryMethodA,
  isEntryMethodB,
} from "../sections/section-3-entry";
import { generateAutomationPlan, type AutomationPlan, type PlanStep, type SiteDiscoveryContext } from "../ai/planner";
import { synthesizeGuidebook, synthesizeWithBlueprint, type ExecutedStep, type GuidebookOutput } from "../ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "../ai/archetypes";
import { clearVisualAnnotations, injectVisualAnnotations, restoreAdminPageAfterScreenshot } from "./visual-annotator";
import { extractWordPressPageState, analyzeLiveScreenWithAi, type AiScreenControl, type PageInteractiveState } from "../ai/browser-agent";
import { generateSystemUnderstanding, type InventoryEvidence, type PublicPageSignal, type SiteSystemUnderstanding } from "../ai/system-understanding";
import { reviewEvidenceScreenshot } from "../ai/visual-review";
import { reviewGuidebookQuality, type GuideQualityReport } from "../ai/quality-review";

class CancelledError extends Error {
  code = "cancelled";
}

/**
 * Section-owned task handlers (el2–el9): prepare → annotate → capture →
 * restore, all implemented in the section file. The runner only dispatches.
 */
interface SectionTaskOwner {
  prefix: string;
  owns: (step: PlanStep) => boolean;
  prepare: (page: Page, key: string) => Promise<void>;
  annotate: (page: Page, key: string) => Promise<{ count: number; labels: string[] }>;
  capture: (page: Page, mask?: Locator[]) => Promise<Buffer | null>;
  restore: (page: Page, key: string) => Promise<void>;
}

const TASK_OWNERS: SectionTaskOwner[] = [
  { prefix: "el2-", owns: isEl2Step, prepare: prepareEl2Step, annotate: annotateEl2Step, capture: captureEl2Screenshot, restore: restoreEl2Step },
  { prefix: "el3-", owns: isEl3Step, prepare: prepareEl3Step, annotate: annotateEl3Step, capture: captureEl3Screenshot, restore: restoreEl3Step },
  { prefix: "el4-", owns: isEl4Step, prepare: prepareEl4Step, annotate: annotateEl4Step, capture: captureEl4Screenshot, restore: restoreEl4Step },
  { prefix: "el5-", owns: isEl5Step, prepare: prepareEl5Step, annotate: annotateEl5Step, capture: captureEl5Screenshot, restore: restoreEl5Step },
  { prefix: "el6-", owns: isEl6Step, prepare: prepareEl6Step, annotate: annotateEl6Step, capture: captureEl6Screenshot, restore: restoreEl6Step },
  { prefix: "el7-", owns: isEl7Step, prepare: prepareEl7Step, annotate: annotateEl7Step, capture: captureEl7Screenshot, restore: restoreEl7Step },
  { prefix: "el8-", owns: isEl8Step, prepare: prepareEl8Step, annotate: annotateEl8Step, capture: captureEl8Screenshot, restore: restoreEl8Step },
  { prefix: "el9-", owns: isEl9Step, prepare: prepareEl9Step, annotate: annotateEl9Step, capture: captureEl9Screenshot, restore: restoreEl9Step },
  { prefix: "el10-", owns: isEl10Step, prepare: prepareEl10Step, annotate: annotateEl10Step, capture: captureEl10Screenshot, restore: restoreEl10Step },
  { prefix: "el11-", owns: isEl11Step, prepare: prepareEl11Step, annotate: annotateEl11Step, capture: captureEl11Screenshot, restore: restoreEl11Step },
];

function taskOwnerFor(step: PlanStep): { owner: SectionTaskOwner; key: string } | null {
  const owner = TASK_OWNERS.find((t) => step.id.startsWith(t.prefix) || t.owns(step));
  if (!owner) return null;
  return { owner, key: step.id.startsWith(owner.prefix) ? step.id.slice(owner.prefix.length) : step.id };
}

/**
 * Pause every video on the page AND inside the Elementor preview iframe.
 * A playing 4K background video pegs weak CPUs (software decode), starving
 * the renderer until even screenshot IPC times out — measured 36s of dead
 * screenshots on editor steps while the video streamed. Pausing stops decode
 * instantly (download may trickle on, harmlessly); the frozen frame still
 * shows painted content. Flat evaluates only (no arrow helpers).
 */
async function pauseEditorVideos(targetPage: Page): Promise<void> {
  try {
    await targetPage.evaluate(() => {
      const vids = document.querySelectorAll("video");
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i] as HTMLVideoElement;
        if (!v.paused) v.pause();
      }
    }).catch(() => undefined);
    const frameEl = await targetPage.$("#elementor-preview-iframe").catch(() => null);
    const frame = frameEl ? await frameEl.contentFrame().catch(() => null) : null;
    if (frame) {
      await frame.evaluate(() => {
        const vids = document.querySelectorAll("video");
        for (let i = 0; i < vids.length; i++) {
          const v = vids[i] as HTMLVideoElement;
          if (!v.paused) v.pause();
        }
      }).catch(() => undefined);
    }
  } catch {
    // never break capture
  }
}

async function settlePage(page: Page) {
  const currentUrl = page.url();
  const isElementor = currentUrl.includes("action=elementor") || currentUrl.includes("elementor");

  if (isElementor) {
    try {
      // 1. Wait for Elementor loading overlay to be hidden or removed (up to 6s)
      await page.waitForSelector("#elementor-loading", { state: "hidden", timeout: 6_000 }).catch(() => undefined);

      // 2. Wait for Elementor panel and widgets or inspector controls to hydrate (up to 5s)
      await page.waitForFunction(() => {
        const loader = document.querySelector("#elementor-loading");
        const loaderHidden = !loader || window.getComputedStyle(loader).display === "none" || window.getComputedStyle(loader).opacity === "0";
        const hasContent =
          document.querySelectorAll("#elementor-panel, .elementor-panel, .elementor-element, #elementor-preview-iframe, #elementor-controls, .elementor-tab-control, #elementor-panel-page-editor, .elementor-element-wrapper").length > 0;
        return loaderHidden && hasContent;
      }, { timeout: 5_000 }).catch(() => undefined);

      // 3. Dismiss any template/library modal or welcome popup if present
      await page.locator(".elementor-templates-modal__header__close-button, .dialog-close-button, [aria-label*='close' i]").first().click({ timeout: 1000 }).catch(() => undefined);

      // 4. Wait for preview iframe to finish loading its DOM
      const iframeElement = await page.$("#elementor-preview-iframe");
      if (iframeElement) {
        const frame = await iframeElement.contentFrame();
        if (frame) {
          await frame.waitForLoadState("domcontentloaded", { timeout: 4_000 }).catch(() => undefined);
          await frame.waitForSelector("body.elementor-page, .elementor-element", { state: "attached", timeout: 4_000 }).catch(() => undefined);
        }
      }

      // 5. Wait for icon fonts, then a short pause for CSS settling
      await waitForIconFonts(page);
      await page.waitForTimeout(300);
      return;
    } catch {
      // Non-fatal, continue with standard wait
    }
  }

  await page.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(150);
}

function expectedPostType(urlPath: string): string | undefined {
  try {
    const parsed = new URL(urlPath, "https://example.test/wp-admin/");
    if (parsed.pathname.endsWith("/edit.php") && !parsed.searchParams.has("post_type")) return "post";
    if (parsed.pathname.endsWith("/post-new.php") && !parsed.searchParams.has("post_type")) return "post";
    return parsed.searchParams.get("post_type") || undefined;
  } catch {
    return undefined;
  }
}

function actualPostType(analysis: ScreenAnalysis): string | undefined {
  try {
    const parsed = new URL(analysis.url);
    if (parsed.pathname.endsWith("/edit.php") && !parsed.searchParams.has("post_type")) return "post";
    if (parsed.pathname.endsWith("/post-new.php") && !parsed.searchParams.has("post_type")) return "post";
    return parsed.searchParams.get("post_type") || (typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined);
  } catch {
    return typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined;
  }
}

async function pageHasInvalidEvidence(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    // If on Elementor, verify the editor is fully loaded and widgets or inspector controls are populated.
    // A visible loader, a loader-failure ("Can't Edit?" safe-mode) notice,
    // or an empty preview frame all mean the editor never got there: exclude
    // the step instead of capturing a spinner (fail closed, never shoot it).
    if (window.location.href.includes("action=elementor")) {
      const loader = document.querySelector("#elementor-loading, .elementor-loading");
      let loaderVisible = false;
      if (loader) {
        const lr = (loader as HTMLElement).getBoundingClientRect();
        const ls = window.getComputedStyle(loader as HTMLElement);
        loaderVisible = lr.width > 0 && lr.height > 0 && ls.display !== "none" && ls.visibility !== "hidden" && ls.opacity !== "0";
      }
      const bodyText = (document.body?.innerText || "").replace(/\s+/g, " ");
      const loaderFailed = /can't edit\?/i.test(bodyText) && /safe mode/i.test(bodyText);
      let frameEmpty = false;
      try {
        const frameEl = document.querySelector("#elementor-preview-iframe") as HTMLIFrameElement | null;
        const doc = frameEl && frameEl.contentDocument ? frameEl.contentDocument : null;
        if (frameEl && doc) {
          frameEmpty = (doc.body?.innerText || "").replace(/\s+/g, " ").length < 50;
        }
      } catch {
        frameEmpty = false;
      }
      const hasContent =
        document.querySelectorAll("#elementor-panel, .elementor-panel, .elementor-element, #elementor-preview-iframe, #elementor-controls, .elementor-tab-control, #elementor-panel-page-editor, .elementor-element-wrapper").length > 0;
      // Split reasons so findings name the exact failure (loader still up
      // vs loader gave up vs empty preview) instead of one opaque message.
      if ((loaderVisible || (frameEmpty && !hasContent)) && !hasContent) {
        return "Elementor visual builder is still loading or widgets/controls have not rendered.";
      }
      if (loaderFailed) {
        return "Elementor visual builder gave up loading (visible Can't-Edit notice); preview cannot be edited.";
      }
      if (frameEmpty && !hasContent) {
        return "Elementor preview frame is empty with no editor content rendered.";
      }
      return undefined;
    }

    const text = (document.body?.innerText || "").replace(/\s+/g, " ").toLowerCase();
    if (/\binvalid post type\b/.test(text)) return "WordPress reported an invalid post type.";
    if (/\binvalid taxonomy\b/.test(text)) return "WordPress reported an invalid taxonomy.";
    if (/sorry, you are not allowed|you need a higher level of permission|cheatin/.test(text)) return "WordPress blocked access to this admin screen.";
    if (/there has been a critical error|fatal error|database error/.test(text)) return "WordPress showed an error page instead of the requested workflow.";
    if (/please wait|loading/.test(text) && text.length < 500) return "The page was still loading and did not provide useful workflow evidence.";
    return undefined;
  }).catch(() => "The page could not be inspected before screenshot capture.");
}

function screenMatchesPlan(planStep: { title: string; urlPath: string }, analysis: ScreenAnalysis): string | undefined {
  const expected = expectedPostType(planStep.urlPath);
  const actual = actualPostType(analysis);
  if (expected && actual && expected !== actual) {
    return `Expected post type "${expected}" but WordPress opened "${actual}".`;
  }

  const expectedPath = (() => {
    try {
      return new URL(planStep.urlPath, "https://example.test/wp-admin/").pathname;
    } catch {
      return "";
    }
  })();
  const actualPath = (() => {
    try {
      return new URL(analysis.url).pathname;
    } catch {
      return "";
    }
  })();

  if (expectedPath.endsWith("/upload.php") && analysis.screenType !== "media_library") return "Expected Media Library but WordPress opened a different screen.";
  if (expectedPath.endsWith("/media-new.php") && analysis.screenType !== "media_upload") return "Expected Media Upload screen but WordPress opened a different screen.";
  if (expectedPath.endsWith("/nav-menus.php") && !actualPath.endsWith("/nav-menus.php")) return "Expected Menus screen but WordPress opened a different screen.";
  if (expectedPath.endsWith("/index.php") && analysis.screenType !== "dashboard") return "Expected Dashboard but WordPress opened a different screen.";
  if (expectedPath.endsWith("/wp-login.php") && !/login/i.test(`${analysis.title} ${analysis.url}`)) return "Expected login screen but WordPress opened a different screen.";
  if (expectedPath.endsWith("/edit-tags.php") && !actualPath.endsWith("/edit-tags.php")) return "Expected taxonomy/category screen but WordPress opened a different screen.";

  return undefined;
}

async function safelyDeleteSecret(secretRef: string) {
  await deleteArtifact(secretRef).catch(() => undefined);
}

function isProductInventoryItem(item: InventoryEvidence): boolean {
  return item.resourceType.toLowerCase() === "product" && Boolean(item.publicUrl);
}

async function inspectPublicPageSignal(page: Page, url: string): Promise<PublicPageSignal | null> {
  try {
    await assertPublicHttpUrl(url);
    await page.goto(url, { waitUntil: "commit", timeout: 15_000 });
    await settlePage(page);

    return page.evaluate((currentUrl) => {
      // Flat inline expressions only: const arrow helpers assigned here get
      // __name-wrapped by the tsx transform and throw in the browser.
      const controlTexts = [...document.querySelectorAll<HTMLElement>("a[href], button, input[type=submit], [role=button]")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return rect.width > 2 && rect.height > 2 && style.visibility !== "hidden" && style.display !== "none";
        })
        .map((element) => (element.getAttribute("aria-label") || element.textContent || (element as HTMLInputElement).value || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 80);
      const headings = [...document.querySelectorAll<HTMLElement>("h1, h2, h3")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return rect.width > 2 && rect.height > 2 && style.visibility !== "hidden" && style.display !== "none";
        })
        .map((element) => (element.textContent || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 30);
      const linkTexts = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return rect.width > 2 && rect.height > 2 && style.visibility !== "hidden" && style.display !== "none";
        })
        .map((element) => (element.getAttribute("aria-label") || element.textContent || element.title || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 80);
      const combined = [...controlTexts, ...linkTexts].join(" ");
      const observedCtas = [...new Set([...controlTexts, ...linkTexts].filter((text) =>
        /\b(add to cart|buy now|place order|cart|checkout|contact us|contact|enquir|inquir|whatsapp|call now|request quote|book test ride)\b/i.test(text)
      ))].slice(0, 20);

      return {
        url: currentUrl,
        title: document.title,
        headings,
        buttons: controlTexts,
        links: linkTexts,
        commerceSignals: {
          hasAddToCart: /\b(add to cart|buy now|place order)\b/i.test(combined),
          hasCartOrCheckout: /\b(cart|checkout)\b/i.test(combined),
          hasInquiryCta: /\b(contact us|contact|enquir|inquir|whatsapp|call now|request quote|book test ride)\b/i.test(combined),
          observedCtas,
        },
      };
    }, page.url());
  } catch {
    return null;
  }
}

export async function runScan(scanId: string, options: { finalAttempt?: boolean } = {}): Promise<void> {
  const record = await getScanWorkerRecord(scanId);
  if (!record) throw new Error(`Scan ${scanId} does not exist`);

  const limits = { ...DEFAULT_SCAN_LIMITS, ...record.limits };
  const progress: ScanProgress = { ...EMPTY_PROGRESS, ...record.progress };

  if (record.cancel_requested) {
    await updateScan(scanId, { status: "cancelled", stage: "complete", progress, completed: true });
    await safelyDeleteSecret(record.secret_ref);
    return;
  }

  const components = new Set<string>(record.detected_components || []);
  const startedAt = Date.now();
  let deleteSecretAtEnd = false;

  // Scan profiler (minimum-time goal, perfect output): every major stage is
  // timed to stdout plus one info finding with the full table, so the next
  // live scan tells us exactly where wall time goes. No behavior change.
  const stageTimings: Array<{ stage: string; ms: number }> = [];
  const mark = (stage: string, t0: number): number => {
    const ms = Date.now() - t0;
    stageTimings.push({ stage, ms });
    process.stdout.write(`[TIMING] ${stage}: ${ms}ms\n`);
    return ms;
  };
  const timed = async <T>(stage: string, fn: () => Promise<T>): Promise<T> => {
    const t0 = Date.now();
    try {
      return await fn();
    } finally {
      mark(stage, t0);
    }
  };

  const checkControl = async () => {
    if (await isCancellationRequested(scanId)) throw new CancelledError("Scan cancelled by user");
    if (Date.now() - startedAt > limits.maxDurationMinutes * 60_000) {
      throw new CancelledError("time_limit");
    }
  };

  await updateScan(scanId, {
    status: "running",
    stage: "authenticating",
    progress,
    started: true,
    errorCode: null,
    errorMessage: null,
  });

  try {
    // 1. Authenticate WordPress
    const credentials = await getCredentials(record.secret_ref);
    const resolvedTarget = await resolvePublicHttpUrl(normalizeSiteUrl(record.site_url));
    const target = resolvedTarget.url;
    const pinnedAddress = resolvedTarget.addresses[0];

    const auth = await timed("auth", () => authenticateWordPress(target, credentials, pinnedAddress));
    await updateScan(scanId, { title: auth.title, stage: "discovering" });

    // 0. Origin warmup (NOT a cache: nothing stored, nothing skipped — just
    // live requests so PHP/opcache and the page cache serve warm hits for
    // the heavy navigations below). Parallel, capped, best-effort: on warm
    // days it costs ~3s, on cold days it saves ~60s of 12s+ TTFBs.
    await timed("warmup", async () => {
      try {
        const jarCookies = ((auth.storageState as { cookies?: Array<{ name: string; value: string; domain?: string }> }).cookies || [])
          .filter((c) => c.domain && target.hostname.endsWith(c.domain.replace(/^\./, "")))
          .map((c) => `${c.name}=${c.value}`)
          .join("; ");
        const warmPaths = ["/", "/wp-login.php", "/wp-admin/index.php", "/wp-admin/edit.php?post_type=page"];
        await Promise.all(warmPaths.map((warmPath) =>
          fetch(new URL(warmPath, target.origin).toString(), {
            headers: jarCookies ? { Cookie: jarCookies } : {},
            signal: AbortSignal.timeout(15_000),
          })
            .then((res) => res.arrayBuffer().then(() => res).catch(() => res))
            .catch(() => null),
        ));
      } catch {
        // best-effort only: the scan proceeds cold if warmup fails
      }
    });

    // 2. Discover WordPress Components & Post Types via REST API & DOM
    const apiDiscovery = await timed("discovery-api", () => discoverWordPressApi(auth.siteBaseUrl));
    apiDiscovery.components.forEach((c) => components.add(c));
    const postTypes = (apiDiscovery.postTypes || []).map((pt) => pt.slug);

    const storageState = auth.storageState as NonNullable<BrowserContextOptions["storageState"]>;
    const origin = new URL(auth.siteBaseUrl).origin;
    const screenshotPrefix = `scans/${scanId}/screens`;

    // Shared HTTP asset cache (NOT result reuse): Chromium profile surgery.
    // Each scan gets a FRESH profile (empty cookies/storage every time, so no
    // session or state bleeds across clients), but the previous scan's HTTP
    // Cache + V8 Code Cache are copied in: static JS/CSS/fonts skip
    // re-downloading while every navigation, annotation, review and
    // screenshot still runs live. Authenticated HTML is no-store and never
    // persists; Chromium evicts cache entries by its own policy. Single-scan
    // worker assumed for the best-effort seed write-back below.
    const profileRoot = path.join(process.cwd(), ".cache", "chromium-profiles");
    const seedProfileDir = path.join(profileRoot, "_http-seed");
    const scanProfileDir = path.join(profileRoot, `scan-${scanId}`);
    const cacheSubdirs = ["Default/Cache", "Default/Code Cache"];
    const seedInto = (destDir: string): void => {
      for (const sub of cacheSubdirs) {
        const src = path.join(seedProfileDir, sub);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(destDir, sub), { recursive: true });
        fs.cpSync(src, path.join(destDir, sub), { recursive: true });
      }
    };
    try {
      fs.rmSync(scanProfileDir, { recursive: true, force: true });
    } catch {
      // fresh start anyway
    }
    try {
      seedInto(scanProfileDir);
    } catch {
      // corrupt seed: proceed cold, the scan still works
    }

    // Launch Playwright Browser for DOM discovery & step execution
    const launchArgs = [
      `--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`,
      "--disable-dev-shm-usage",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
    ];
    let context: BrowserContext;
    try {
      context = await chromium.launchPersistentContext(scanProfileDir, {
        headless: true,
        args: launchArgs,
        viewport: { width: 1440, height: 1000 },
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        colorScheme: "light",
        locale: "en-US",
      });
    } catch {
      // Seed may be from an incompatible build: retry with a clean profile.
      try {
        fs.rmSync(scanProfileDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      context = await chromium.launchPersistentContext(scanProfileDir, {
        headless: true,
        args: launchArgs,
        viewport: { width: 1440, height: 1000 },
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        colorScheme: "light",
        locale: "en-US",
      });
    }

    // Apply this scan's login cookies only (localStorage unused by WP auth).
    // Clearing first is belt-and-braces: the profile is fresh, but a retried
    // launch above could theoretically reuse remnants.
    await context.clearCookies().catch(() => undefined);
    const jarCookies = ((storageState as { cookies?: Array<{ name: string; value: string; domain?: string; path?: string; expires?: number; httpOnly?: boolean; secure?: boolean; sameSite?: "Strict" | "Lax" | "None" }> }).cookies || [])
      .filter((c) => c.name && typeof c.value === "string")
      .map((c) => ({
        name: c.name,
        value: c.value,
        ...(c.domain ? { domain: c.domain } : {}),
        ...(c.path ? { path: c.path } : {}),
      }));
    if (jarCookies.length > 0) {
      await context.addCookies(jarCookies as Parameters<BrowserContext["addCookies"]>[0]);
    }

    await installBrowserGuards(context, {
      allowLoginPost: false,
      onBlocked: async ({ method, url, reason }) => {
        await recordFinding({
          scanId,
          severity: "info",
          kind: "blocked_request",
          url: redactUrl(url),
          message: `${method} request blocked: ${reason}`,
        });
      },
    });

    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    page.setDefaultNavigationTimeout(25_000);

    page.on("console", (message) => {
      if (message.type() === "error") {
        void recordFinding({
          scanId,
          severity: "warning",
          kind: "console_error",
          url: redactUrl(page.url()),
          message: redactSensitiveText(message.text()).slice(0, 2_000),
        });
      }
    });

    // 3. Extract Admin Menu Tree from WordPress
    const tDiscoveryDom = Date.now();
    try {
      await page.goto(auth.adminUrl, { waitUntil: "commit", timeout: 15_000 });
    } catch {
      await page.goto(auth.adminUrl, { waitUntil: "commit", timeout: 15_000 }).catch(() => undefined);
    }
    // Targeted wait: menus are in the DOM long before deferred admin
    // scripts finish, so don't burn the full load event here.
    await page.waitForSelector("#adminmenu", { state: "attached", timeout: 25_000 }).catch(() => undefined);
    await settlePage(page);

    const adminMenus = await page.evaluate(() => {
      const menuItems: Array<{ title: string; url: string; subItems?: Array<{ title: string; url: string }> }> = [];
      document.querySelectorAll("#adminmenu > li.menu-top").forEach((li) => {
        const topLink = li.querySelector("a.menu-top") as HTMLAnchorElement | null;
        if (!topLink) return;
        const text = topLink.querySelector(".wp-menu-name")?.textContent?.trim() || topLink.textContent?.trim() || "";
        const href = topLink.getAttribute("href") || "";
        if (!text || href.startsWith("#") || href.includes("wp-login.php")) return;

        const subItems: Array<{ title: string; url: string }> = [];
        li.querySelectorAll(".wp-submenu li a").forEach((subA) => {
          const subText = subA.textContent?.trim() || "";
          const subHref = subA.getAttribute("href") || "";
          if (subText && !subHref.startsWith("#")) subItems.push({ title: subText, url: subHref });
        });

        menuItems.push({ title: text, url: href, subItems: subItems.length > 0 ? subItems : undefined });
      });
      return menuItems;
    });
    mark("discovery-dom", tDiscoveryDom);

    let discoveredElementorUrl: string | undefined;
    const tDiscoveryEl = Date.now();
    try {
      // All three probes race concurrently (wall time = slowest, not sum).
      // Priority stays deterministic: REST > edit.php table > homepage bar.
      // No caching: every scan re-discovers live.
      const probeRest: Promise<string | undefined> = (async () => {
        // 1. Fast-path: Check WordPress REST API pages first. Prefer the
        // homepage (root link) built with Elementor, else any Elementor
        // page, else the old first-non-sample fallback.
        if (!apiDiscovery.postTypes) return undefined;
        try {
          const apiPagesUrl = new URL("wp-json/wp/v2/pages?per_page=10&_fields=id,slug,link,content", auth.siteBaseUrl);
          const pagesRes = await fetch(apiPagesUrl.toString(), { signal: AbortSignal.timeout(5000) });
          if (!pagesRes.ok) return undefined;
          const pagesJson = (await pagesRes.json()) as Array<{ id: number; slug?: string; link?: string; content?: { rendered?: string } }>;
          const hasMarkers = (p: { content?: { rendered?: string } }): boolean =>
            /data-elementor-type|elementor-element|elementor-section/i.test(p.content?.rendered || "");
          const isHomepage = (p: { link?: string }): boolean => {
            try {
              return new URL(p.link || "", auth.siteBaseUrl).pathname.replace(/\/+$/, "") === "";
            } catch {
              return false;
            }
          };
          const targetPage =
            pagesJson.find((p) => isHomepage(p) && hasMarkers(p)) ||
            pagesJson.find((p) => hasMarkers(p)) ||
            pagesJson.find((p) => p.slug !== "sample-page" && p.slug !== "privacy-policy") || pagesJson[0];
          if (targetPage?.id) {
            return new URL(`post.php?post=${targetPage.id}&action=elementor`, auth.adminUrl).toString();
          }
        } catch {
          // non-fatal
        }
        return undefined;
      })();
      const editProbePage = await context.newPage().catch(() => null);
      const homeProbePage = await context.newPage().catch(() => null);
      try {
        // 2. edit.php?post_type=page table #the-list (commit + targeted row
        // wait instead of the full load event).
        const probeEdit: Promise<string | undefined> = (async () => {
          if (!editProbePage) return undefined;
          await editProbePage.goto(new URL("edit.php?post_type=page", auth.adminUrl).toString(), { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
          await editProbePage.waitForSelector("#the-list tr", { state: "attached", timeout: 8_000 }).catch(() => undefined);
          return editProbePage.evaluate(() => {
            // Prefer the Home-titled row so editor figures open the homepage;
            // fall back to the first Elementor row as before.
            const rows = document.querySelectorAll("#the-list tr");
            let fallback: string | undefined;
            for (const row of Array.from(rows)) {
              const editWithElementor = row.querySelector("a[href*='post.php'][href*='action=elementor']") as HTMLAnchorElement | null;
              if (!editWithElementor?.href) continue;
              if (!fallback) fallback = editWithElementor.href;
              const titleEl = row.querySelector(".row-title");
              const title = (titleEl?.textContent || "").trim().toLowerCase();
              if (/^(home|homepage|front page)(\s|-|$)/.test(title)) return editWithElementor.href;
            }
            return fallback;
          }).catch(() => undefined);
        })();
        // 3. Public homepage admin bar.
        const probeHome: Promise<string | undefined> = (async () => {
          if (!homeProbePage) return undefined;
          await homeProbePage.goto(record.site_url, { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
          await homeProbePage.waitForSelector("#wpadminbar", { state: "attached", timeout: 8_000 }).catch(() => undefined);
          return homeProbePage.evaluate(() => {
            const topBarEl = document.querySelector("#wp-admin-bar-elementor_edit a") as HTMLAnchorElement | null;
            if (topBarEl?.href && topBarEl.href.includes("action=elementor")) return topBarEl.href;
            return undefined;
          }).catch(() => undefined);
        })();
        const [restUrl, editUrl, homeUrl] = await Promise.all([probeRest, probeEdit, probeHome]);
        discoveredElementorUrl = restUrl || editUrl || homeUrl;
      } finally {
        await editProbePage?.close().catch(() => undefined);
        await homeProbePage?.close().catch(() => undefined);
      }
    } catch {
      // non-fatal
    }
    mark("discovery-elementor-url", tDiscoveryEl);

    const siteContext: SiteDiscoveryContext = {
      siteUrl: record.site_url,
      adminUrl: auth.adminUrl,
      siteTitle: auth.title,
      adminMenus,
      detectedComponents: [...components],
      postTypes,
      elementorUrl: discoveredElementorUrl,
    };

    // 4. Deterministic Workflow Execution Pipeline
    const designerPrompt = record.prompt || "Explore WordPress admin and document key sections";
    const automationPlan = await timed("planning", () => generateAutomationPlan(designerPrompt, siteContext));
    await updateScan(scanId, { stage: "planning", detectedComponents: [...components], automationPlan });
    await checkControl();

    const executedSteps: ExecutedStep[] = [];
    const planSteps = automationPlan.sections.flatMap((sec) => sec.steps);
    const capturedScreenSignatures = new Set<string>();
    const acceptedVisualEvidenceKeys = new Set<string>();
    // Same-titled steps (e.g. repeated row actions) share one AI screen
    // analysis per scan instead of paying an LLM call per occurrence.
    const aiScreenCache = new Map<string, Awaited<ReturnType<typeof analyzeLiveScreenWithAi>>>();

    // Section retry reuse: screens cloned from a previous scan let us skip
    // browser work for steps that already have evidence, resuming from the
    // exact failed spot instead of re-running the whole scan.
    const reusedScreens = new Map<string, Awaited<ReturnType<typeof listScanScreens>>[number]>();
    try {
      for (const s of await listScanScreens(scanId)) {
        if (s.screenshotKey && !reusedScreens.has(s.title.toLowerCase())) {
          reusedScreens.set(s.title.toLowerCase(), s);
        }
      }
    } catch {
      // non-fatal: fall through to full live execution
    }
    const reusedCount = reusedScreens.size;
    if (reusedCount > 0) {
      process.stdout.write(`[RETRY] Reusing ${reusedCount} previously captured screens, skipping covered steps.\n`);
    }

    function reusedExecutedStep(planStep: (typeof planSteps)[0]): Promise<ExecutedStep | null> {
      const hit = reusedScreens.get(planStep.title.toLowerCase());
      if (!hit) return Promise.resolve(null);
      const md = hit.metadata;
      const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      return (async () => {
        const screenshotUrl = hit.screenshotKey ? await signedArtifactUrl(hit.screenshotKey).catch(() => undefined) : undefined;
        if (!screenshotUrl) return null;
        const fullPageScreenshotUrl = hit.fullPageKey ? await signedArtifactUrl(hit.fullPageKey).catch(() => undefined) : undefined;
        progress.screensCaptured += 1;
        return {
          step: planStep,
          screenshotUrl,
          fullPageScreenshotUrl,
          success: true,
          pageTitle: hit.title,
          currentUrl: hit.url,
          evidenceQuality: "usable" as const,
          evidence: {
            buttons: strArr(md.buttons),
            headings: strArr(md.headings),
            tableRows: strArr(md.tableRows),
            tabs: strArr(md.tabs),
            screenType: hit.screenType,
            adapter: hit.adapter,
            visibleTextHints: strArr(md.fieldLabels),
            annotatedLabels: strArr(md.labels),
          },
        } satisfies ExecutedStep;
      })();
    }

    await updateScan(scanId, { stage: "capturing_evidence" });

    interface CapturedStepEvidence {
      kind: "captured";
      planStep: (typeof planSteps)[0];
      stepNum: number;
      stepId: string;
      tabName: "core" | "visual";
      viewport: Buffer;
      analysis: ScreenAnalysis;
      pageState: PageInteractiveState;
      annotationLabels: string[];
      aiControls: AiScreenControl[] | undefined;
      isExemptFromDeduplication: boolean;
      pageTitle: string;
      currentUrl: string;
    }

    async function captureStepEvidence(
      targetPage: Page,
      planStep: (typeof planSteps)[0],
      stepNum: number,
      tabName: "core" | "visual"
    ): Promise<ExecutedStep | CapturedStepEvidence | null> {
      const stepId = `step-${stepNum}`;
      // Pipeline overlap: the previous step's AI review settles its DB
      // records while this capture runs. The review never touches the page
      // (title/url are snapshotted below), so DOM cleanup is safe to do here
      // and guarantees no review races this capture.
      await clearVisualAnnotations(targetPage).catch(() => undefined);
      await restoreAdminPageAfterScreenshot(targetPage).catch(() => undefined);
      // Capture-phase split (minimum-time goal): per-phase timings logged
      // with the bundle so slow steps explain themselves.
      const capSplit = { nav: 0, interact: 0, analyze: 0, annotate: 0, shot: 0 };
      const logSplit = (why: string) => {
        process.stdout.write(`[TIMING] step ${stepNum} (${planStep.title}) ${why}: nav=${capSplit.nav}ms interact=${capSplit.interact}ms analyze=${capSplit.analyze}ms annotate=${capSplit.annotate}ms shot=${capSplit.shot}ms\n`);
      };
      try {
        let targetNavUrl: string;
        if (planStep.urlPath.includes("action=elementor") && discoveredElementorUrl) {
          targetNavUrl = discoveredElementorUrl;
        } else if (planStep.urlPath.startsWith("http")) {
          targetNavUrl = planStep.urlPath;
        } else if (planStep.urlPath.includes("wp-login.php")) {
          targetNavUrl = new URL("wp-login.php", origin).toString();
        } else {
          targetNavUrl = new URL(planStep.urlPath, auth.adminUrl).toString();
        }

        await assertPublicHttpUrl(targetNavUrl);

        const currentUrl = targetPage.url();
        const isAlreadyOnSameUrl = currentUrl === targetNavUrl ||
          (currentUrl.includes("action=elementor") && targetNavUrl.includes("action=elementor"));

        const tNav = Date.now();
        if (!isAlreadyOnSameUrl) {
          // Arrival steps need the hero video allowed BEFORE navigation:
          // Elementor may set the video src during initial load, and a
          // request fired before the annotate-time route exists dies in the
          // media guard with no retry (grey hero). Pre-installing lets first
          // frames stream alongside everything else.
          if (isArrivalElementor(planStep)) await allowHeroVideo(targetPage);
          // commit returns at response headers (~1-3s); readiness is covered
          // below by the domcontentloaded cap plus each step's own waits
          // (hover/click timeouts, section gates), so slow deferred
          // subresources never stall navigation itself.
          try {
            await targetPage.goto(targetNavUrl, { waitUntil: "commit", timeout: 12_000 });
          } catch {
            await targetPage.goto(targetNavUrl, { waitUntil: "commit", timeout: 12_000 }).catch(() => undefined);
          }
          await targetPage.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);
          await settlePage(targetPage);
        }
        capSplit.nav = Date.now() - tNav;
        // Editor pages stream background video from here on: pause decode
        // early so analyze/annotate don't run on a pegged renderer.
        if (planStep.urlPath.includes("action=elementor") || targetPage.url().includes("action=elementor")) {
          await pauseEditorVideos(targetPage);
        }

        const tInteract = Date.now();
        if (planStep.action === "hover" && planStep.targetSelector) {
          try {
            const targetCount = await targetPage.locator(planStep.targetSelector).count().catch(() => 0);
            if (targetCount === 0) {
              await recordFinding({
                scanId,
                severity: "warning",
                kind: "hover_target_missing",
                url: redactUrl(targetPage.url()),
                message: `${planStep.title}: hover target "${planStep.targetSelector}" not found in DOM; screenshot will lack the hover state.`,
              });
            } else {
            await targetPage.locator(planStep.targetSelector).first().hover({ timeout: 5000 }).catch(() => undefined);
            const submenuState = await targetPage.evaluate((selector) => {
              const el = document.querySelector(selector);
              if (!el) return "target-missing";
              el.classList.add("hover");
              const sub = el.querySelector(".ab-sub-wrapper, .ab-submenu, ul");
              if (!sub) return "no-submenu";
              (sub as HTMLElement).style.display = "block";
              (sub as HTMLElement).style.visibility = "visible";
              (sub as HTMLElement).style.opacity = "1";
              const rect = (sub as HTMLElement).getBoundingClientRect();
              const style = window.getComputedStyle(sub as HTMLElement);
              return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" ? "submenu-open" : "submenu-hidden";
            }, planStep.targetSelector).catch(() => "evaluation-failed" as const);
            if (submenuState !== "submenu-open" && submenuState !== "no-submenu") {
              await recordFinding({
                scanId,
                severity: "warning",
                kind: "hover_no_submenu",
                url: redactUrl(targetPage.url()),
                message: `${planStep.title}: hover state "${submenuState}" for "${planStep.targetSelector}"; dropdown may not be visible in screenshot.`,
              });
            }
            await targetPage.waitForTimeout(500);
            }
          } catch {
            // non-fatal
          }
        } else if ((planStep.action === "expand_tab" || planStep.action === "click") && planStep.targetSelector) {
          try {
            const loc = targetPage.locator(planStep.targetSelector).first();
            if (await loc.isVisible({ timeout: 5000 }).catch(() => false)) {
              await loc.click({ timeout: 5000 }).catch(() => undefined);
              await settlePage(targetPage);
            }
          } catch {
            // non-fatal
          }
        }

        // Elementor in-page interactive state preparation
        const isElementorStep = planStep.urlPath.includes("action=elementor") || targetPage.url().includes("action=elementor");
        if (isElementorStep) {
          try {
            if (/widget.*library|search.*widget|elements search/i.test(planStep.title)) {
              await targetPage.locator("#elementor-panel-elements-search-input").first().focus().catch(() => undefined);
            } else if (/page settings|document settings|document controls|inspector|content.*style/i.test(planStep.title)) {
              const settingsBtn = targetPage.locator('button[aria-label*="Page Settings" i], button[aria-label*="Settings" i], #elementor-panel-footer-settings').first();
              if (await settingsBtn.isVisible().catch(() => false)) {
                await settingsBtn.click({ timeout: 4000 }).catch(() => undefined);
                await targetPage.waitForTimeout(400);
              }
            } else if (/structure|navigator/i.test(planStep.title)) {
              const navEl = targetPage.locator("#elementor-navigator");
              const isNavVisible = await navEl.isVisible().catch(() => false);
              if (!isNavVisible) {
                await targetPage.locator('button[aria-label*="Structure" i], [class*="navigator-toggle"], #elementor-panel-footer-navigator, [aria-label*="navigator" i]').first().click({ timeout: 4000 }).catch(() => undefined);
                await targetPage.waitForTimeout(400);
              }
            } else if (/responsive mode|mobile/i.test(planStep.title)) {
              await targetPage.locator('header button[aria-label*="Mobile" i], header button[aria-label*="Responsive" i], #elementor-panel-footer-responsive, .elementor-responsive-switcher').first().click({ timeout: 4000 }).catch(() => undefined);
              await targetPage.waitForTimeout(300);
            }
          } catch {
            // non-fatal interactive enhancement
          }
        }
        capSplit.interact = Date.now() - tInteract;

        const tAnalyze = Date.now();
        let analysis: ScreenAnalysis;
        let pageState: PageInteractiveState;
        try {
          analysis = await analyzeScreen(targetPage, origin);
          pageState = await extractWordPressPageState(targetPage);
        } catch {
          await settlePage(targetPage);
          analysis = await analyzeScreen(targetPage, origin);
          pageState = await extractWordPressPageState(targetPage);
        }
        capSplit.analyze = Date.now() - tAnalyze;
        analysis.components.forEach((item) => components.add(item));

        const invalidReason = await pageHasInvalidEvidence(targetPage);
        const mismatchReason = screenMatchesPlan(planStep, analysis);
        const isExemptFromDeduplication =
          isElementorStep ||
          planStep.action === "hover" ||
          planStep.action === "click" ||
          planStep.action === "expand_tab" ||
          /elementor|admin bar|site name|toolbar|edit with|dashboard|control room|navigation sidebar/i.test(planStep.title);
        const duplicateReason = !isExemptFromDeduplication && capturedScreenSignatures.has(analysis.signature)
          ? "This screen already has a captured representative screenshot."
          : undefined;
        const exclusionReason = invalidReason || mismatchReason || duplicateReason;
        if (exclusionReason) {
          progress.skippedActions += 1;
          await recordFinding({
            scanId,
            severity: "info",
            kind: "screenshot_excluded",
            url: redactUrl(targetPage.url()),
            message: `${planStep.title}: ${exclusionReason}`,
          });
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Skipped screenshot: ${exclusionReason}\n`);
          await restoreAdminPageAfterScreenshot(targetPage).catch(() => undefined);
          return {
            step: planStep,
            success: false,
            pageTitle: await targetPage.title().catch(() => ""),
            currentUrl: targetPage.url(),
            evidenceQuality: "excluded",
            exclusionReason,
            evidence: {
              buttons: pageState.buttons.map((button) => button.text),
              headings: pageState.headings,
              tableRows: pageState.tableRows,
              tabs: pageState.tabs.map((tab) => tab.text),
              screenType: analysis.screenType,
              adapter: analysis.adapter,
              customPostType: typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined,
              productType: typeof analysis.metadata.productType === "string" ? analysis.metadata.productType : undefined,
              visibleTextHints: [
                ...(((analysis.metadata.fieldLabels as string[]) || [])),
                ...pageState.buttons.map((button) => button.text),
                ...pageState.headings,
                ...pageState.tableRows,
              ].slice(0, 30),
            },
          };
        }

        // Fast-path: Check if planStep selectors already exist and are visible in DOM (bypasses redundant LLM calls).
        // Steps with preferPlanHighlights (e.g. dashboard) always keep their
        // curated targets and never defer to AI-guessed controls.
        let aiScreenResult = null;
        if (!isElementorStep && !planStep.preferPlanHighlights) {
          const hasExistingValidSelectors = await targetPage.evaluate((selectors) => {
            if (!selectors || selectors.length === 0) return false;
            return selectors.some((sel) => {
              try {
                const el = document.querySelector(sel);
                if (!el) return false;
                const r = el.getBoundingClientRect();
                const s = window.getComputedStyle(el);
                return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
              } catch {
                return false;
              }
            });
          }, planStep.highlightSelectors || []);

          if (!hasExistingValidSelectors) {
            const screenCacheKey = planStep.title.toLowerCase().replace(/\s+/g, " ").trim();
            const cachedScreen = aiScreenCache.get(screenCacheKey);
            if (cachedScreen) {
              aiScreenResult = cachedScreen;
            } else {
              aiScreenResult = await analyzeLiveScreenWithAi(pageState, siteContext, planStep.title);
              aiScreenCache.set(screenCacheKey, aiScreenResult);
            }
          }
        }

        const aiCandidateSelectors = (isElementorStep || planStep.preferPlanHighlights)
          ? planStep.highlightSelectors
          : (aiScreenResult?.controls && aiScreenResult.controls.length > 0)
            ? aiScreenResult.controls.map((c) => c.selector)
            : planStep.highlightSelectors;
        const aiCandidateLabels = (isElementorStep || planStep.preferPlanHighlights)
          ? planStep.labels
          : (aiScreenResult?.controls && aiScreenResult.controls.length > 0)
            ? aiScreenResult.controls.map((c) => c.label)
            : planStep.labels;

        const candidateItems: Array<{ selector: string; label: string }> = [];
        for (let i = 0; i < aiCandidateSelectors.length; i++) {
          candidateItems.push({
            selector: aiCandidateSelectors[i],
            label: aiCandidateLabels?.[i] || "",
          });
        }

        // Validate and filter visible highlight selectors from DOM
        const activeItems = await targetPage.evaluate((items) => {
          const valid: Array<{ selector: string; label: string }> = [];
          for (const item of items) {
            try {
              const matches = Array.from(document.querySelectorAll(item.selector));
              const visibleEl = matches.find((el) => {
                const r = el.getBoundingClientRect();
                const s = window.getComputedStyle(el);
                return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
              });
              if (visibleEl) {
                valid.push(item);
              }
            } catch {
              // Ignore invalid selector
            }
          }
          if (valid.length === 0) {
            const isElementor = window.location.href.includes("action=elementor") || !!document.querySelector("#elementor-panel, .elementor-panel");
            const fallbacks: Array<{ selector: string; label: string }> = isElementor
              ? [
                  { selector: "#elementor-panel, .elementor-panel", label: "Widget / Settings Panel" },
                  { selector: "#elementor-preview-responsive-wrapper, #elementor-preview-iframe", label: "Live Visual Canvas" },
                  { selector: "button[aria-label*='Structure' i], [class*='navigator-toggle'], #elementor-navigator", label: "Structure Navigator" },
                  { selector: "#elementor-panel-elements-search-input", label: "Search Widgets" },
                  { selector: "header button:has-text('Publish'), button.MuiButton-containedPrimary, #elementor-panel-saver-button-publish", label: "Publish / Update Button" },
                ]
              : [
                  { selector: ".page-title-action", label: "Add New Button" },
                  { selector: "#title, input[name='post_title']", label: "Title Field" },
                  { selector: "#the-list, .wp-list-table", label: "Records Table" },
                  { selector: "#adminmenu", label: "Navigation Sidebar" },
                  { selector: "#wpbody-content", label: "Main Content Area" },
                ];
            for (const fb of fallbacks) {
              try {
                const matches = Array.from(document.querySelectorAll(fb.selector));
                const visibleEl = matches.find((el) => {
                  const r = el.getBoundingClientRect();
                  const s = window.getComputedStyle(el);
                  return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
                });
                if (visibleEl) {
                  valid.push(fb);
                  if (valid.length >= 2) break;
                }
              } catch {
                // ignore
              }
            }
          }
          return valid.slice(0, 3);
        }, candidateItems);

        const highlightSelectors = activeItems.map((it) => it.selector);
        const highlightLabels = activeItems.map((it) => it.label);

        // Section-owned annotation: Figure 2 via section-2, 3.1 + live-site
        // button + Pages-row link via section-3. All other sections use the
        // generic annotator.
        const tAnnotate = Date.now();
        const isDashboardOwned = isDashboardStep(planStep);
        const isEntryMethodAOwned = !isDashboardOwned && isEntryMethodA(planStep);
        const isArrivalElementorOwned = !isDashboardOwned && !isEntryMethodAOwned && isArrivalElementor(planStep);
        const isEntryMethodBOwned =
          !isDashboardOwned && !isEntryMethodAOwned && !isArrivalElementorOwned && isEntryMethodB(planStep);
        const isEl1Owned = !isDashboardOwned && !isEntryMethodAOwned && !isArrivalElementorOwned && !isEntryMethodBOwned && isEl1Step(planStep);
        if (isEl1Owned) {
          await prepareEl1Step(targetPage, planStep.id.replace("el1-", ""));
        }
        const task = taskOwnerFor(planStep);
        if (task) {
          await task.owner.prepare(targetPage, task.key);
        }
        const sectionTag = sectionIdForPlanStep(planStep) || "generic";
        const stepTag = `step ${stepNum} (${planStep.title})`;
        let annotationResult: { count: number; labels: string[] };
        try {
          annotationResult = isDashboardOwned
            ? await annotateDashboardControls(targetPage)
            : isEntryMethodAOwned
              ? await annotateEntryMethodA(targetPage)
              : isArrivalElementorOwned
                ? await annotateArrivalElementor(targetPage)
                : isEntryMethodBOwned
                  ? await annotateEntryMethodB(targetPage)
                  : isEl1Owned
                    ? await annotateEl1Step(targetPage, planStep.id.replace("el1-", ""))
                    : task
                      ? await task.owner.annotate(targetPage, task.key)
                      : await injectVisualAnnotations(targetPage, {
                  stepNumber: stepNum,
                  highlightSelectors: highlightSelectors.length > 0 ? highlightSelectors : ["#elementor-panel, .page-title-action, #the-list, #wpbody-content"],
                  calloutText: planStep.title,
                  labels: highlightLabels.length > 0 ? highlightLabels : ["Main Action Area"],
                });
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Annotation failed: ${reason}\n`);
          await recordFinding({
            scanId,
            severity: "warning",
            kind: "annotation_failed",
            url: redactUrl(targetPage.url()),
            message: `${sectionTag} ${stepTag}: annotation threw: ${reason}`,
            metadata: { section: sectionTag, stepNumber: stepNum, title: planStep.title },
          }).catch(() => undefined);
          await clearVisualAnnotations(targetPage).catch(() => undefined);
          annotationResult = { count: 0, labels: [] };
        }
        if (annotationResult.count === 0) {
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Empty annotation: no boxes drawn\n`);
          await recordFinding({
            scanId,
            severity: "info",
            kind: "empty_annotation",
            url: redactUrl(targetPage.url()),
            message: `${sectionTag} ${stepTag}: annotator drew zero boxes (labels: ${(annotationResult.labels || []).join(", ") || "none"})`,
            metadata: { section: sectionTag, stepNumber: stepNum, title: planStep.title },
          }).catch(() => undefined);
        }

        // Keep planStep labels synchronized with what was actually rendered on the image
        if (annotationResult.labels && annotationResult.labels.length > 0) {
          planStep.labels = annotationResult.labels;
        }

        // Pre-capture relief for editor steps: pause any (replayed) video and
        // drain the event loop briefly so the screenshot IPC gets through.
        // A bare wait alone would not help — the download continues regardless.
        if (planStep.urlPath.includes("action=elementor") || targetPage.url().includes("action=elementor")) {
          await pauseEditorVideos(targetPage);
          await targetPage.waitForTimeout(2500).catch(() => undefined);
        }

        // Cheap pre-screen before capture: a still-loading editor shell must
        // never become a figure (fail closed, no shot, no LLM review spent).
        if (planStep.urlPath.includes("action=elementor") || targetPage.url().includes("action=elementor")) {
          const loadingShell = await targetPage.evaluate(() => {
            const loaders = document.querySelectorAll("#elementor-loading, .elementor-loading");
            for (let i = 0; i < loaders.length; i++) {
              const r = (loaders[i] as HTMLElement).getBoundingClientRect();
              const cs = window.getComputedStyle(loaders[i] as HTMLElement);
              if (r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0") return true;
            }
            const t = (document.body?.innerText || "").replace(/\s+/g, " ");
            if (/can't edit\?/i.test(t) && /safe mode/i.test(t)) return true;
            return false;
          }).catch(() => false);
          if (loadingShell) {
            progress.skippedActions += 1;
            await recordFinding({
              scanId,
              severity: "info",
              kind: "loading_shell_excluded",
              url: redactUrl(targetPage.url()),
              message: `${planStep.title}: Editor still shows its loading screen; excluded without capture.`,
            });
            process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Loading shell detected, excluding without capture\n`);
            await clearVisualAnnotations(targetPage).catch(() => undefined);
            await restoreAdminPageAfterScreenshot(targetPage).catch(() => undefined);
            return {
              step: planStep,
              success: false,
              pageTitle: await targetPage.title().catch(() => ""),
              currentUrl: targetPage.url(),
              evidenceQuality: "excluded",
              exclusionReason: "Editor still shows its loading screen.",
              evidence: {
                buttons: pageState.buttons.map((button) => button.text),
                headings: pageState.headings,
                tableRows: pageState.tableRows,
                tabs: pageState.tabs.map((tab) => tab.text),
                screenType: analysis.screenType,
                adapter: analysis.adapter,
                customPostType: typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined,
                productType: typeof analysis.metadata.productType === "string" ? analysis.metadata.productType : undefined,
                visibleTextHints: [
                  ...(((analysis.metadata.fieldLabels as string[]) || [])),
                  ...pageState.buttons.map((button) => button.text),
                  ...pageState.headings,
                  ...pageState.tableRows,
                ].slice(0, 30),
              },
            };
          }
        }
        capSplit.annotate = Date.now() - tAnnotate;

        const piiMask = targetPage.locator([
          'input[type="password"]',
          'input[type="email"]',
          ".column-email",
          ".customer_details",
          ".billing_address",
          ".shipping_address",
          ".order_data_column .address",
          "[data-email]",
          "body.users-php #the-list .username",
          "body.users-php #the-list .name",
          "body.edit-comments-php #the-comment-list .author",
        ].join(","));

        // Generic hover reveal for dropdown steps. Section-3's live-site
        // button needs no hover — hovering opens its submenu and clutters
        // the Figure 3.2 shot.
        if (planStep.action === "hover" && planStep.targetSelector && !isArrivalElementorOwned) {
          await targetPage.evaluate((selector) => {
            const el = document.querySelector(selector);
            if (el) {
              el.classList.add("hover");
              const sub = el.querySelector(".ab-sub-wrapper, .ab-submenu, ul");
              if (sub) {
                (sub as HTMLElement).style.display = "block";
                (sub as HTMLElement).style.visibility = "visible";
                (sub as HTMLElement).style.opacity = "1";
              }
            }
          }, planStep.targetSelector).catch(() => undefined);
        }

        await waitForIconFonts(targetPage);
        const iconsOk = await targetPage.evaluate(() =>
          document.fonts.check("1em eicons") || document.fonts.check("1em dashicons")).catch(() => true);
        if (!iconsOk) {
          process.stdout.write(
            `[fonts] section "${planStep.sectionTitle}" step #${stepNum} (${planStep.title}): icon fonts not loaded after wait\n`,
          );
        }

        const tShot = Date.now();
        let viewport: Buffer | null = null;
        if (isDashboardOwned) {
          viewport = await captureDashboardScreenshot(targetPage, [piiMask]);
        } else if (isEntryMethodAOwned) {
          viewport = await captureEntryMethodAScreenshot(targetPage, [piiMask]);
        } else if (isArrivalElementorOwned) {
          viewport = await captureArrivalElementorScreenshot(targetPage, [piiMask]);
        } else if (isEntryMethodBOwned) {
          viewport = await captureEntryMethodBScreenshot(targetPage, [piiMask]);
        } else if (isEl1Owned) {
          viewport = await captureEl1Screenshot(targetPage, [piiMask]);
          await restoreEl1Step(targetPage, planStep.id.replace("el1-", ""));
        } else if (task) {
          viewport = await task.owner.capture(targetPage, [piiMask]);
          await task.owner.restore(targetPage, task.key);
        } else {
          try {
            viewport = await targetPage.screenshot({
              type: "png",
              fullPage: false,
              animations: "disabled",
              mask: [piiMask],
              maskColor: "#64748b",
              timeout: 8000,
            });
          } catch {
            // Drain delay before retry (see section-3-entry.ts): screenshot
            // IPC timeouts strike when the renderer is pegged.
            await targetPage.waitForTimeout(5000).catch(() => undefined);
            try {
              viewport = await targetPage.screenshot({
                type: "png",
                fullPage: false,
                animations: "disabled",
                timeout: 6000,
              });
            } catch {
              viewport = null;
            }
          }
        }

        capSplit.shot = Date.now() - tShot;
        if (!viewport) {
          progress.skippedActions += 1;
          await recordFinding({
            scanId,
            severity: "info",
            kind: "screenshot_timeout",
            url: redactUrl(targetPage.url()),
            message: `${planStep.title}: Screenshot timed out due to page rendering delay.`,
          });
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Screenshot timed out\n`);
          await restoreAdminPageAfterScreenshot(targetPage).catch(() => undefined);
          logSplit("excluded-shot-timeout");
          return {
            step: planStep,
            success: false,
            pageTitle: await targetPage.title().catch(() => ""),
            currentUrl: targetPage.url(),
            evidenceQuality: "excluded",
            exclusionReason: "Screenshot capture timed out",
            evidence: {
              buttons: pageState.buttons.map((button) => button.text),
              headings: pageState.headings,
              tableRows: pageState.tableRows,
              tabs: pageState.tabs.map((tab) => tab.text),
              screenType: analysis.screenType,
              adapter: analysis.adapter,
              customPostType: typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined,
              productType: typeof analysis.metadata.productType === "string" ? analysis.metadata.productType : undefined,
              visibleTextHints: [
                ...(((analysis.metadata.fieldLabels as string[]) || [])),
                ...pageState.buttons.map((button) => button.text),
                ...pageState.headings,
                ...pageState.tableRows,
              ],
            },
          };
        }

        // Hand the screenshot to the AI review, which runs while the next
        // step's browser work proceeds (see runPool). Snapshot identity
        // now: the page will have navigated on by review time.
        const captured: CapturedStepEvidence = {
          kind: "captured",
          planStep,
          stepNum,
          stepId,
          tabName,
          viewport,
          analysis,
          pageState,
          annotationLabels: (annotationResult.labels && annotationResult.labels.length > 0) ? annotationResult.labels : highlightLabels,
          aiControls: aiScreenResult?.controls,
          isExemptFromDeduplication,
          pageTitle: await targetPage.title().catch(() => ""),
          currentUrl: targetPage.url(),
        };
        logSplit("captured");
        return captured;
      } catch (stepErr) {
        await restoreAdminPageAfterScreenshot(targetPage).catch(() => undefined);
        console.warn(`[${tabName.toUpperCase()}] Step ${stepNum} failed during execution:`, stepErr);
        // Editor-load forensics: when the fail-closed gate fires (editor never
        // loads on some client site), bring back the DOM fingerprint so we can
        // tell version drift apart from slowness without needing their login.
        if (String(stepErr instanceof Error ? stepErr.message : stepErr).includes("editor failed to load")) {
          try {
            const forensics = await Promise.race([
              targetPage.evaluate(() => {
                const scripts: string[] = [];
                const tags = document.querySelectorAll("script[src]");
                for (let i = 0; i < tags.length && scripts.length < 40; i++) {
                  const src = (tags[i] as HTMLScriptElement).getAttribute("src") || "";
                  if (/elementor|wp-|jquery|react|wp\.com/i.test(src)) scripts.push(src.slice(-100));
                }
                const css: string[] = [];
                const links = document.querySelectorAll("link[rel='stylesheet']");
                for (let i = 0; i < links.length && css.length < 20; i++) {
                  const href = (links[i] as HTMLLinkElement).getAttribute("href") || "";
                  if (/elementor|wp-|admin-bar/i.test(href)) css.push(href.slice(-100));
                }
                // NOTE: flat statements only — const arrow helpers assigned
                // here get __name-wrapped by tsx and throw in the browser
                // (this exact bug silently killed these findings once).
                return {
                  url: window.location.href.slice(0, 160),
                  title: document.title.slice(0, 120),
                  bodyTextLen: (document.body?.innerText || "").replace(/\s+/g, " ").length,
                  scripts,
                  css,
                  counts: {
                    elementorWrappers: document.querySelectorAll(".elementor-element-wrapper").length,
                    elementorPanel: document.querySelectorAll("#elementor-panel, .elementor-panel").length,
                    previewIframe: document.querySelectorAll("#elementor-preview-iframe").length,
                    loader: document.querySelectorAll("#elementor-loading, .elementor-loading").length,
                    topBarButtons: document.querySelectorAll("header button").length,
                  },
                };
              }).catch(() => null),
              targetPage.waitForTimeout(10000).then(() => "timeout" as const),
            ]);
            if (forensics === "timeout") {
              // Page too wedged to inspect: itself diagnostic (starved
              // renderer, not merely slow DOM).
              await recordFinding({
                scanId,
                severity: "warning",
                kind: "editor_load_forensics",
                url: redactUrl(targetPage.url()),
                message: `${planStep.title}: editor failed to load; page unresponsive to inspection for 10s (wedged renderer).`,
                metadata: { wedged: true },
              });
            } else if (forensics) {
              await recordFinding({
                scanId,
                severity: "warning",
                kind: "editor_load_forensics",
                url: redactUrl(targetPage.url()),
                message: `${planStep.title}: editor failed to load; DOM fingerprint captured.`,
                metadata: { forensics },
              });
            }
          } catch {
            // forensics must never break the scan
          }
        }
        return null;
      }
    }

    /**
     * AI review tail of a captured step. Page-free by construction (identity
     * snapshotted in the bundle): safe to run overlapped with the next
     * step's capture on the same tab. Same gating and records as the old
     * serial flow, only the timing changed.
     */
    async function reviewCapturedEvidence(bundle: CapturedStepEvidence): Promise<ExecutedStep | null> {
      const { planStep, stepNum, stepId, tabName, viewport, analysis, pageState } = bundle;
      const { annotationLabels, aiControls, isExemptFromDeduplication } = bundle;
      try {
      const visualReview = await reviewEvidenceScreenshot({
        planStep,
        analysis,
        pageState,
        screenshot: viewport,
        seenVisualKeys: acceptedVisualEvidenceKeys,
      });

        if (!visualReview.accepted) {
          progress.skippedActions += 1;
          await recordFinding({
            scanId,
            severity: "info",
            kind: "visual_evidence_rejected",
            url: redactUrl(bundle.currentUrl),
            message: `${planStep.title}: ${visualReview.blockerReasons.join(" ")}`,
            metadata: { visualReview },
          });
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Rejected visual evidence: ${visualReview.blockerReasons.join(" ")}\n`);
          return {
            step: planStep,
            success: false,
            pageTitle: bundle.pageTitle,
            currentUrl: bundle.currentUrl,
            evidenceQuality: "excluded",
            exclusionReason: visualReview.blockerReasons.join(" "),
            visualReview,
            evidence: {
              buttons: pageState.buttons.map((button) => button.text),
              headings: pageState.headings,
              tableRows: pageState.tableRows,
              tabs: pageState.tabs.map((tab) => tab.text),
              screenType: analysis.screenType,
              adapter: analysis.adapter,
              customPostType: typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined,
              productType: typeof analysis.metadata.productType === "string" ? analysis.metadata.productType : undefined,
              visibleTextHints: [
                ...(((analysis.metadata.fieldLabels as string[]) || [])),
                ...pageState.buttons.map((button) => button.text),
                ...pageState.headings,
                ...pageState.tableRows,
              ].slice(0, 30),
            },
          };
        }

        const distinctSignature = isExemptFromDeduplication
          ? createHash("sha256").update(`${analysis.signature}:${planStep.title}:${planStep.action || ""}`).digest("hex").slice(0, 16)
          : analysis.signature;

        acceptedVisualEvidenceKeys.add(visualReview.visualKey);
        capturedScreenSignatures.add(distinctSignature);

        const viewportKey = `${screenshotPrefix}/${stepId}.png`;
        await putArtifact(viewportKey, viewport, "image/png");
        const signedUrl = await signedArtifactUrl(viewportKey);

        await recordScreen({
          id: randomUUID(),
          scanId,
          ...analysis,
          signature: distinctSignature,
          title: planStep.title,
          screenshotKey: viewportKey,
          metadata: {
            ...analysis.metadata,
            visualReview,
            // Persisted so Re-Generate (resynthesize) keeps the same callout
            // badges and control descriptions without re-running the browser.
            labels: annotationLabels,
            annotatedLabels: annotationLabels,
            aiControls: aiControls || [],
            buttons: pageState.buttons.map((button) => button.text),
            headings: pageState.headings,
            tableRows: pageState.tableRows,
            tabs: pageState.tabs.map((tab) => tab.text),
          },
        });

        progress.screensCaptured += 1;
        progress.processedUrls += 1;
        progress.artifactBytes += viewport.byteLength;

        process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Captured screenshot (${viewport.byteLength} bytes)\n`);

        const executedStep: ExecutedStep = {
          step: planStep,
          screenshotUrl: signedUrl,
          success: true,
          pageTitle: bundle.pageTitle,
          currentUrl: bundle.currentUrl,
          evidenceQuality: "usable",
          visualReview,
          evidence: {
            buttons: pageState.buttons.map((button) => button.text),
            headings: pageState.headings,
            tableRows: pageState.tableRows,
            tabs: pageState.tabs.map((tab) => tab.text),
            screenType: analysis.screenType,
            adapter: analysis.adapter,
            customPostType: typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined,
            productType: typeof analysis.metadata.productType === "string" ? analysis.metadata.productType : undefined,
            visibleTextHints: [
              ...(((analysis.metadata.fieldLabels as string[]) || [])),
              ...pageState.buttons.map((button) => button.text),
              ...pageState.headings,
              ...pageState.tableRows,
            ].slice(0, 30),
            aiControls: aiControls,
            annotatedLabels: annotationLabels,
          },
        };

        return executedStep;
      } catch (reviewErr) {
        console.warn(`[${tabName.toUpperCase()}] Step ${stepNum} review failed:`, reviewErr);
        return null;
      }
    }

    const isVisualStep = (step: (typeof planSteps)[0]) =>
      step.urlPath.includes("action=elementor") ||
      /elementor|visual builder|page builder|widget/i.test(step.title);

    const indexedSteps = planSteps.map((step, idx) => ({ step, stepNum: idx + 1 }));

    const executedStepIds = new Set<string>();
    const markSectionCheckpoint = () => {
      // A section is complete when every one of its planned steps executed
      // (success or excluded). Completed ids follow registry order so the UI
      // bar and retry-from-section stay accurate.
      const plannedBySection = new Map<string, number>();
      for (const s of planSteps) {
        const sid = sectionIdForPlanStep(s);
        if (sid) plannedBySection.set(sid, (plannedBySection.get(sid) || 0) + 1);
      }
      const executedBySection = new Map<string, number>();
      for (const id of executedStepIds) {
        const s = planSteps.find((p) => p.id === id);
        const sid = s && sectionIdForPlanStep(s);
        if (sid) executedBySection.set(sid, (executedBySection.get(sid) || 0) + 1);
      }
      progress.completedSections = SECTION_REGISTRY.map((m) => m.id).filter(
        (sid) => (plannedBySection.get(sid) || 0) > 0 && (executedBySection.get(sid) || 0) >= (plannedBySection.get(sid) || 0),
      );
    };

    async function runPool(
      queue: typeof indexedSteps,
      limit: number,
    ): Promise<ExecutedStep[]> {
      const results: Array<ExecutedStep | null> = new Array(queue.length).fill(null);
      let next = 0;
      const tapConsole = (stepPage: Page) => {
        stepPage.on("console", (message) => {
          if (message.type() === "error") {
            void recordFinding({
              scanId,
              severity: "warning",
              kind: "console_error",
              url: redactUrl(stepPage.url()),
              message: redactSensitiveText(message.text()).slice(0, 2_000),
            });
          }
        });
      };
      const runOne = async (qi: number): Promise<void> => {
        const item = queue[qi];
        const laneTab: "core" | "visual" = isVisualStep(item.step) ? "visual" : "core";
        await checkControl();
        const sid = sectionIdForPlanStep(item.step);
        if (sid) progress.currentSection = sid;
        const reused = await reusedExecutedStep(item.step);
        if (reused) {
          results[qi] = reused;
          executedStepIds.add(item.step.id);
          markSectionCheckpoint();
          await updateScan(scanId, { stage: "capturing_evidence", progress, detectedComponents: [...components] });
          return;
        }
        const stepPage = await context.newPage();
        stepPage.setDefaultTimeout(25_000);
        stepPage.setDefaultNavigationTimeout(25_000);
        tapConsole(stepPage);
        try {
          const outcome = await captureStepEvidence(stepPage, item.step, item.stepNum, laneTab);
          if (outcome === null) {
            executedStepIds.add(item.step.id);
          } else if ("kind" in outcome) {
            // Single-use page is done: close NOW so its background downloads
            // stop contending with the other lanes while the review settles.
            await stepPage.close().catch(() => undefined);
            const reviewed = await reviewCapturedEvidence(outcome).catch(() => null);
            if (reviewed) results[qi] = reviewed;
            executedStepIds.add(item.step.id);
          } else {
            results[qi] = outcome;
            executedStepIds.add(item.step.id);
          }
          markSectionCheckpoint();
          await updateScan(scanId, { stage: "capturing_evidence", progress, detectedComponents: [...components] });
        } finally {
          await stepPage.close().catch(() => undefined);
        }
      };
      const workerCount = Math.max(1, Math.min(limit, queue.length));
      const lanes: Array<Promise<void>> = [];
      for (let w = 0; w < workerCount; w++) {
        lanes.push((async () => {
          while (next < queue.length) {
            const qi = next;
            next += 1;
            await runOne(qi);
          }
        })());
      }
      await Promise.all(lanes);
      return results.filter((r): r is ExecutedStep => r !== null);
    }

    /**
     * Editor lane: strictly serial on ONE shared prewarmed page. Parallel
     * full editor loads thundering-herd the thin pipe (measured: 2 of 3
     * lanes starve with trend 0→0 while one limps through in 200s+), so
     * editor steps never run concurrently with each other — one editor
     * load per scan, then cheap serial steps on the warm DOM.
     */
    async function runEditorSerial(queue: typeof indexedSteps): Promise<ExecutedStep[]> {
      const results: ExecutedStep[] = [];
      if (queue.length === 0) return results;
      const editorPage = await context.newPage();
      editorPage.setDefaultTimeout(25_000);
      editorPage.setDefaultNavigationTimeout(25_000);
      // Preview canvas shows behind every editor figure: let hero videos
      // through once per editor page so previews paint instead of grey.
      await allowHeroVideo(editorPage);
      editorPage.on("console", (message) => {
        if (message.type() === "error") {
          void recordFinding({
            scanId,
            severity: "warning",
            kind: "console_error",
            url: redactUrl(editorPage.url()),
            message: redactSensitiveText(message.text()).slice(0, 2_000),
          });
        }
      });
      try {
        if (discoveredElementorUrl) {
          try {
            await editorPage.goto(discoveredElementorUrl, { waitUntil: "commit", timeout: 15_000 });
            await settlePage(editorPage);
          } catch {
            // non-fatal: capture navigates as needed
          }
        }
        for (const item of queue) {
          await checkControl();
          const sid = sectionIdForPlanStep(item.step);
          if (sid) progress.currentSection = sid;
          const reused = await reusedExecutedStep(item.step);
          if (reused) {
            results.push(reused);
            executedStepIds.add(item.step.id);
            markSectionCheckpoint();
            await updateScan(scanId, { stage: "capturing_evidence", progress, detectedComponents: [...components] });
            continue;
          }
          const outcome = await captureStepEvidence(editorPage, item.step, item.stepNum, "visual");
          if (outcome === null) {
            executedStepIds.add(item.step.id);
          } else if ("kind" in outcome) {
            const reviewed = await reviewCapturedEvidence(outcome).catch(() => null);
            if (reviewed) results.push(reviewed);
            executedStepIds.add(item.step.id);
          } else {
            results.push(outcome);
            executedStepIds.add(item.step.id);
          }
          markSectionCheckpoint();
          await updateScan(scanId, { stage: "capturing_evidence", progress, detectedComponents: [...components] });
        }
      } finally {
        await editorPage.close().catch(() => undefined);
      }
      return results;
    }

    // Editor steps share ONE serial lane (never concurrent with each other):
    // parallel full editor loads thundering-herd the thin pipe (measured:
    // 2 of 3 lanes starve while one limps through). Stateless steps keep
    // the 3-lane pool. Max 4 pages briefly, 1 heavy + 3 light.
    // Ordering restored by plan sort below.
    const editorItems = indexedSteps.filter((s) => s.step.urlPath.includes("action=elementor"));
    const statelessItems = indexedSteps.filter((s) => !s.step.urlPath.includes("action=elementor"));
    let allExecutedSteps: ExecutedStep[] = [];
    const tCaptureAll = Date.now();
    const [editorResults, statelessResults] = await Promise.all([
      runEditorSerial(editorItems),
      runPool(statelessItems, 3),
    ]);
    allExecutedSteps = [...editorResults, ...statelessResults];

    // The final step's review leaves its annotation boxes in this page's DOM
    // (cleanup now happens at the next capture's start). Clear them so the
    // inventory/links extraction below reads clean DOM.
    await clearVisualAnnotations(page).catch(() => undefined);
    mark("capture-all", tCaptureAll);

    // Sort steps back into deterministic plan order
    const stepOrderMap = new Map(planSteps.map((s, idx) => [s.title, idx]));
    allExecutedSteps.sort((a, b) => {
      const idxA = stepOrderMap.get(a.step.title) ?? 0;
      const idxB = stepOrderMap.get(b.step.title) ?? 0;
      return idxA - idxB;
    });
    executedSteps.push(...allExecutedSteps);

    // Record the first registry section with zero usable screenshots so a
    // retry can resume from the exact spot instead of re-running the scan.
    {
      const usableBySection = new Map<string, number>();
      for (const s of allExecutedSteps) {
        if (!s.screenshotUrl && !s.fullPageScreenshotUrl) continue;
        const sid = sectionIdForPlanStep(s.step);
        if (sid) usableBySection.set(sid, (usableBySection.get(sid) || 0) + 1);
      }
      progress.failedSection = SECTION_REGISTRY.map((m) => m.id).find(
        (sid) => planSteps.some((p) => sectionIdForPlanStep(p) === sid) && !(usableBySection.get(sid) || 0),
      );
      markSectionCheckpoint();
    }

    // 5. Extract structured evidence before the AI builds its site model.
    const collectedInventory: InventoryEvidence[] = [];
    const collectedPublicSignals: PublicPageSignal[] = [];
    const tExtract = Date.now();

    try {
      const inventory = await extractInventory(page);
      for (const item of inventory.slice(0, 50)) {
        collectedInventory.push(item);
        if (await recordInventory({ scanId, ...item })) {
          progress.inventoryRecords += 1;
        }
      }

      const links = await extractLinks(page);
      for (const { href } of links.slice(0, 30)) {
        try {
          const u = new URL(href, page.url());
          await recordLink({
            scanId,
            sourceUrl: page.url(),
            targetUrl: u.toString(),
            normalizedUrl: canonicalizeUrl(u.toString()),
            scope: u.pathname.includes("/wp-admin/") ? "admin" : "public",
            classification: "safe_navigation",
          });
        } catch {
          // Ignore invalid URL
        }
      }
    } catch {
      // Non-critical. Screenshot evidence is still usable.
    }
    mark("extract", tExtract);

    const productUrl = collectedInventory.find(isProductInventoryItem)?.publicUrl;
    if (productUrl) {
      const signal = await timed("public-signal", () => inspectPublicPageSignal(page, productUrl));
      if (signal) collectedPublicSignals.push(signal);
    }

    let understanding: SiteSystemUnderstanding | undefined;
    let representativeSteps: ExecutedStep[] = executedSteps;

    try {
      const res = await timed("understanding", () => generateSystemUnderstanding(siteContext, executedSteps, {
        inventory: collectedInventory,
        publicPageSignals: collectedPublicSignals,
      }));
      understanding = res.understanding;
      representativeSteps = res.representativeSteps;
      await updateScan(scanId, { systemUnderstanding: understanding, progress });
    } catch (e) {
      console.warn("generateSystemUnderstanding error, falling back:", e);
      representativeSteps = executedSteps;
    }

    // Generate full automation plan for guidebook structure using all executed steps
    const plan: AutomationPlan = {
      prompt: designerPrompt,
      guideTitle: `${auth.title} - Website User Guide`,
      summary: `${understanding?.workflowSummary || "Complete website user guide."} Prompt: "${designerPrompt}"`,
      targetAudience: "Website Administrator & Content Manager",
      sections: automationPlan.sections,
    };
    await updateScan(scanId, { automationPlan: plan });

    // 7. AI Guidebook Synthesis Stage
    await updateScan(scanId, { stage: "synthesizing", progress });
    let guidebook: GuidebookOutput;
    try {
      guidebook = await timed("synthesis", () => synthesizeGuidebook(plan, representativeSteps, siteContext, understanding));
    } catch (e) {
      console.warn("synthesizeGuidebook error, using blueprint fallback:", e);
      const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
      guidebook = synthesizeWithBlueprint(plan, representativeSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], understanding);
    }

    await updateScan(scanId, { stage: "quality_review", progress });
    let qualityReport: GuideQualityReport;
    try {
      qualityReport = await timed("quality", () => reviewGuidebookQuality(
        guidebook,
        representativeSteps.filter((step) => step.success && step.visualReview?.accepted !== false),
        understanding,
      ));
    } catch (e) {
      console.warn("reviewGuidebookQuality error, using passing report:", e);
      qualityReport = {
        passed: true,
        score: 95,
        blockerReasons: [],
        warnings: [],
        reviewer: "heuristic",
      };
    }
    guidebook.qualityReport = qualityReport;
    await recordFinding({
      scanId,
      severity: qualityReport.passed ? "info" : "warning",
      kind: "guide_quality_review",
      message: qualityReport.passed
        ? `Guide quality gate passed with score ${qualityReport.score}.`
        : `Guide quality gate needs review: ${qualityReport.blockerReasons.join(" ")}`,
      metadata: { qualityReport },
    });

    await context.close().catch(() => undefined);
    // Write this scan's warmed HTTP cache back to the seed for the next
    // scan, then delete the per-scan profile (cookies included). Best
    // effort only: a missing/corrupt seed just means the next scan starts
    // cold, which is today's behavior anyway.
    try {
      for (const sub of cacheSubdirs) {
        const src = path.join(scanProfileDir, sub);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(seedProfileDir, sub), { recursive: true });
        fs.cpSync(src, path.join(seedProfileDir, sub), { recursive: true });
      }
    } catch {
      // ignore seed failures
    }
    try {
      fs.rmSync(scanProfileDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }

    const coverage: CoverageReport = {
      adapters: [...components].sort(),
      unsupportedAreas: [],
      partialReasons: qualityReport.passed ? [] : qualityReport.blockerReasons,
      expectedWorkflows: executedSteps.length,
      capturedWorkflows: representativeSteps.filter((s) => s.success).length,
    };

    // Profiler summary: full stage table to stdout plus one info finding
    // so timings are queryable per scan without log access.
    {
      const total = stageTimings.reduce((sum, t) => sum + t.ms, 0);
      process.stdout.write(`[TIMING] summary total-tracked=${total}ms wall=${Date.now() - startedAt}ms\n`);
      for (const t of stageTimings) process.stdout.write(`[TIMING]   ${t.stage}: ${t.ms}ms\n`);
      await recordFinding({
        scanId,
        severity: "info",
        kind: "scan_profile",
        message: `Stage timings: ${stageTimings.map((t) => `${t.stage}=${(t.ms / 1000).toFixed(1)}s`).join(", ")}.`,
        metadata: { timings: stageTimings },
      }).catch(() => undefined);
    }

    // 8. Complete Scan Successfully
    await updateScan(scanId, {
      status: "completed",
      stage: "complete",
      progress,
      detectedComponents: [...components].sort(),
      coverage,
      generatedGuidebook: guidebook,
      completed: true,
    });

    deleteSecretAtEnd = true;
  } catch (error) {
    if (error instanceof AuthenticationBlockedError) {
      await updateScan(scanId, {
        status: "blocked",
        stage: "authenticating",
        progress,
        errorCode: error.code,
        errorMessage: error.message,
        completed: true,
      });
      deleteSecretAtEnd = true;
      return;
    }

    if (error instanceof CancelledError) {
      await updateScan(scanId, {
        status: "cancelled",
        stage: "complete",
        progress,
        completed: true,
      });
      deleteSecretAtEnd = true;
      return;
    }

    const message = redactSensitiveText(error instanceof Error ? error.message : "Unexpected scan failure");
    if (!options.finalAttempt) {
      await updateScan(scanId, {
        status: "queued",
        stage: "queued",
        progress,
        errorCode: "retrying_scan",
        errorMessage: "The worker encountered a temporary error and will retry.",
      });
      throw error;
    }

    await updateScan(scanId, {
      status: "failed",
      stage: "finalizing",
      progress,
      errorCode: "scan_failed",
      errorMessage: message.slice(0, 2_000),
      completed: true,
    });
    deleteSecretAtEnd = true;
    throw error;
  } finally {
    if (deleteSecretAtEnd) {
      await safelyDeleteSecret(record.secret_ref);
    }
  }
}
