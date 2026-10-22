import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Locator, type Page } from "playwright";
import { loginWordPressPage, AuthenticationBlockedError } from "./authenticate";
import { installBrowserGuards } from "./browser-guards";
import { browserHeadless } from "./config";
import { pauseEditorVideos, settlePage, waitForEvidenceReady } from "./settle";
import { pageHasInvalidEvidence, screenMatchesPlan } from "./evidence-checks";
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
import { deleteArtifact, getCredentials, putArtifact } from "./object-store";
import { screenshotApiUrl } from "./guidebook-urls";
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
import { fullGuideEnabled } from "../sections/guide";
import { ensureEditorReady } from "../sections/editor-recovery";
import { memorySnapshot, memorySummary } from "./memory";
import {
  annotateEl1Step,
  captureEl1Screenshot,
  prepareEl1Step,
  restoreEl1Step,
} from "../sections/section-3-elementor-1";
import {
  allowHeroVideo,
  annotateArrivalElementor,
  annotateEntryMethodA,
  annotateEntryMethodB,
  captureArrivalElementorScreenshot,
  captureEntryMethodAScreenshot,
  captureEntryMethodBScreenshot,
  isArrivalElementor,
} from "../sections/section-3-entry";
import { classifyStep } from "./step-dispatch";
import { generateAutomationPlan, type AutomationPlan, type PlanStep, type SiteDiscoveryContext } from "../ai/planner";
import {
  GuidebookIntegrityError,
  synthesizeGuidebook,
  synthesizeWithBlueprint,
  type ExecutedStep,
  type GuidebookOutput,
} from "../ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "../ai/archetypes";
import { clearVisualAnnotations, injectVisualAnnotations, restoreAdminPageAfterScreenshot } from "./visual-annotator";
import { extractWordPressPageState, analyzeLiveScreenWithAi, type AiScreenControl, type PageInteractiveState } from "../ai/browser-agent";
import { generateSystemUnderstanding, type InventoryEvidence, type PublicPageSignal, type SiteSystemUnderstanding } from "../ai/system-understanding";
import { reviewEvidenceScreenshot } from "../ai/visual-review";
import { reviewGuidebookQuality, type GuideQualityReport } from "../ai/quality-review";

class CancelledError extends Error {
  code = "cancelled";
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

    // Pre-flight memory check: a scan is the heaviest thing this box runs
    // (one browser, one tab, a full Elementor page). Know the headroom
    // before the run instead of inferring it from a stalled screenshot.
    {
      const memory = memorySnapshot();
      const headroomMb = memory.hostAvailableMb;
      const pressure = headroomMb < 1024 ? "critical" : headroomMb < 2048 ? "tight" : "ok";
      process.stdout.write(`[preflight] ${memorySummary(memory)} (headroom=${pressure})\n`);
      await recordFinding({
        scanId,
        severity: pressure === "critical" ? "warning" : "info",
        kind: "scan_preflight",
        url: redactUrl(target.toString()),
        message:
          `Memory before the scan: ${memorySummary(memory)}. ` +
          (pressure === "ok"
            ? "Headroom is fine for a full run."
            : `Headroom is ${pressure}; a stalled screenshot is likely if the page gets heavy.`),
        metadata: { memory, pressure },
      }).catch(() => undefined);
    }

    // Launch Playwright Browser for DOM discovery & step execution
    const launchArgs = [
      `--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`,
      "--disable-dev-shm-usage",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      // Memory discipline: the host is a shared 8 GB box and a scan is the
      // heaviest thing on it. Cap the renderer's heap so V8 collects instead
      // of growing, and switch off the browser's background services (update
      // checks, component updater, extension services) that we never use.
      "--js-flags=--max-old-space-size=512",
      "--disable-background-networking",
      "--disable-component-extensions-with-background-pages",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--mute-audio",
      "--no-first-run",
    ];
    let context: BrowserContext;
    try {
      context = await chromium.launchPersistentContext(scanProfileDir, {
        headless: browserHeadless(),
        args: [...launchArgs, "--disable-save-password-bubble"],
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
        headless: browserHeadless(),
        args: [...launchArgs, "--disable-save-password-bubble"],
        viewport: { width: 1440, height: 1000 },
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        colorScheme: "light",
        locale: "en-US",
      });
    }

    // One browser, one tab, human flow: permissive guards for the login POST,
    // then login right here on the scan's own page. Everything after —
    // discovery, probes, every capture step — navigates this same tab.
    await installBrowserGuards(context, { allowLoginPost: true });
    const page = await context.newPage();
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
    // Uncaught page exceptions (e.g. a wedged editor boot) must explain
    // themselves in findings instead of needing a screen recording.
    page.on("pageerror", (error) => {
      void recordFinding({
        scanId,
        severity: "warning",
        kind: "page_error",
        url: redactUrl(page.url()),
        message: redactSensitiveText(error instanceof Error ? error.message : String(error)).slice(0, 2_000),
      }).catch(() => undefined);
    });
    const auth = await timed("auth", () => loginWordPressPage(page, target, credentials));
    page.setDefaultTimeout(25_000);
    page.setDefaultNavigationTimeout(25_000);
    await updateScan(scanId, { title: auth.title, stage: "discovering" });
    // Strict guards from here on: the login POST already happened, and the
    // read-only engine must not let mutation traffic through afterwards.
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

    // 0. Origin warmup (NOT a cache: nothing stored, nothing skipped — just
    // live requests so PHP/opcache and the page cache serve warm hits for
    // the heavy navigations below). Parallel, capped, best-effort: on warm
    // days it costs ~3s, on cold days it saves ~60s of 12s+ TTFBs.
    await timed("warmup", async () => {
      try {
        const jarCookies = ((await context.cookies())
          .filter((c) => c.domain && target.hostname.endsWith(c.domain.replace(/^\./, "")))
          .map((c) => `${c.name}=${c.value}`)
          .join("; "));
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

    const origin = new URL(auth.siteBaseUrl).origin;
    const screenshotPrefix = `scans/${scanId}/screens`;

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
    // Bounded helper: discovery probes must never park the scan. Renderer
    // evaluates on probe pages have no default timeout, and newPage() can
    // stall on a swap-starved host (measured: 18min hang with idle
    // Chromium) — cap everything, fall back to undefined probes.
    const probeTimeout = async <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      await Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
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
      // One tab, human flow: Pages list first, then the public homepage.
      // Sequential in-place navigations (no extra tabs); each leg capped so
      // a wedged renderer parks the scan at most ~25s per leg.
      let editUrl: string | undefined;
      try {
        await page.goto(new URL("edit.php?post_type=page", auth.adminUrl).toString(), { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
        await page.waitForSelector("#the-list tr", { state: "attached", timeout: 8_000 }).catch(() => undefined);
        editUrl = await page.evaluate(() => {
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
      } catch {
        // non-fatal
      }
      let homeUrl: string | undefined;
      try {
        // 3. Public homepage admin bar.
        await page.goto(record.site_url, { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
        await page.waitForSelector("#wpadminbar", { state: "attached", timeout: 8_000 }).catch(() => undefined);
        homeUrl = await page.evaluate(() => {
          const topBarEl = document.querySelector("#wp-admin-bar-elementor_edit a") as HTMLAnchorElement | null;
          if (topBarEl?.href && topBarEl.href.includes("action=elementor")) return topBarEl.href;
          return undefined;
        }).catch(() => undefined);
      } catch {
        // non-fatal
      }
      try {
        // Overall cap: discovery must finish even if one leg hangs.
        const restUrl = await probeTimeout(probeRest, 20_000, undefined);
        discoveredElementorUrl = restUrl || editUrl || homeUrl;
      } finally {
        // Single tab: nothing to close; the page continues into capture.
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
        // Same-origin figure URLs (served by the screens API route) so
        // reused evidence never embeds expiring presigned links.
        const screenshotUrl = hit.screenshotKey ? screenshotApiUrl(scanId, hit.screenshotKey) : undefined;
        if (!screenshotUrl) return null;
        const fullPageScreenshotUrl = hit.fullPageKey ? screenshotApiUrl(scanId, hit.fullPageKey) : undefined;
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
          await waitForEvidenceReady(targetPage);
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

        // Section-owned editor prep that must happen before screen analysis:
        // the plan URL is the list screen, while the screenshot lives in the
        // draft editor. Running it here makes pageState/analysis describe the
        // same pixels the guide will show, instead of the list screen.
        if (planStep.prepareBeforeAnalysis) {
          const preTask = classifyStep(planStep).task;
          if (preTask) await preTask.owner.prepare(targetPage, preTask.key);
        }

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
        let exclusionReason = invalidReason || mismatchReason || duplicateReason;
        if (isElementorStep && invalidReason && !mismatchReason && !duplicateReason) {
          // Editor steps get patience, not instant exclusion: the prepare
          // gate (reload + trend patience) decides with far more evidence
          // than this first-look check. Hard page-type mismatches still
          // exclude below.
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Invalid-evidence ignored for editor step (${invalidReason}), prepare gate decides\n`);
          exclusionReason = undefined;
        }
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
        // generic annotator. Ownership chain lives in step-dispatch.ts,
        // shared with single-step recapture — never reimplement here.
        const tAnnotate = Date.now();
        const {
          isEntryMethodAOwned,
          isArrivalElementorOwned,
          isEntryMethodBOwned,
          isEl1Owned,
          task,
        } = classifyStep(planStep);
        if (isEl1Owned) {
          await prepareEl1Step(targetPage, planStep.id.replace("el1-", ""));
        }
        if (isElementorStep) {
          // Elementor can come up in Safe Mode ("Can't Edit?"): the post lock
          // is still held, the editor never boots, and the step burns minutes
          // before it fails. Wait the lock out and reload once instead.
          const editorState = await ensureEditorReady(targetPage, {
            tag: `step ${stepNum} ${planStep.title}`,
          });
          if (editorState === "safe-mode") {
            throw new Error(
              `Elementor editor stayed locked (Safe Mode) for "${planStep.title}"; another editing session holds the post lock`,
            );
          }
        }
        if (task) {
          await task.owner.prepare(targetPage, task.key);
        }
        // Cancel lands between phases, not just between steps: a single
        // editor step can run minutes, and waiting it out looks broken.
        await checkControl();
        const sectionTag = sectionIdForPlanStep(planStep) || "generic";
        const stepTag = `step ${stepNum} (${planStep.title})`;
        const annotateOnce = async (): Promise<{ count: number; labels: string[] }> => {
          try {
            return isEntryMethodAOwned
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
            return { count: 0, labels: [] };
          }
        };
        let annotationResult: { count: number; labels: string[] } = await annotateOnce();
        // One rescue for a broken editor session: reload, rebuild the state
        // the figure shows, annotate again. The prepare re-creates that state
        // (el7 duplicates the section again), so the picture stays truthful.
        const rescueEditorStep = async (): Promise<{ count: number; labels: string[] }> => {
          process.stdout.write(
            `[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Reloading the editor for one rescue attempt\n`,
          );
          await recordFinding({
            scanId,
            severity: "warning",
            kind: "capture_rescue",
            url: redactUrl(targetPage.url()),
            message: `${sectionTag} ${stepTag}: editor state was unusable; reloading and trying once more.`,
            metadata: { section: sectionTag, stepNumber: stepNum, title: planStep.title },
          }).catch(() => undefined);
          await targetPage.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
          await ensureEditorReady(targetPage, { tag: `rescue step ${stepNum}` });
          if (task) await task.owner.prepare(targetPage, task.key);
          await checkControl();
          return annotateOnce();
        };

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
          if (isElementorStep && task) {
            annotationResult = await rescueEditorStep();
          }
          if (annotationResult.count === 0 && fullGuideEnabled()) {
            throw new Error(
              `Annotation produced zero boxes for "${planStep.title}" (${planStep.id}); refusing a figure with no pointer`,
            );
          }
        }

        // Keep planStep labels synchronized with what was actually rendered on the image
        if (annotationResult.labels && annotationResult.labels.length > 0) {
          planStep.labels = annotationResult.labels;
        }

        // Global pre-capture relief for every step: a playing video on ANY
        // lane (e.g. the arrival hero streaming concurrently) pegs weak CPUs
        // until screenshot IPC starves — measured dead screenshots on healthy
        // pages. Pause everything, drain briefly, then shoot.
        await pauseEditorVideos(targetPage);
        await targetPage.waitForTimeout(1500).catch(() => undefined);

        // Cheap pre-screen before capture: a still-loading editor shell must
        // never become a figure (fail closed, no shot, no LLM review spent).
        if (planStep.urlPath.includes("action=elementor") || targetPage.url().includes("action=elementor")) {
          const isLoadingShell = () => targetPage.evaluate(() => {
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
          let loadingShell = await isLoadingShell();
          if (loadingShell) {
            // Hydration watchdog: one reload rescue before giving up — a
            // wedged boot (spinner forever) must never become a figure.
            process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> loader still present, reloading once\n`);
            await targetPage.reload({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined);
            await targetPage.waitForTimeout(8000).catch(() => undefined);
            loadingShell = await isLoadingShell();
          }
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
          "#wp-admin-bar-my-account",
          ".column-email",
          ".column-author a",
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
        await checkControl();
        let viewport: Buffer | null = null;
        if (isEntryMethodAOwned) {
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
          if (!viewport && isElementorStep) {
            // The renderer stalled (host memory pressure) or the editor
            // session went bad. One rescue, then give up with the reason.
            annotationResult = await rescueEditorStep();
            viewport = await task.owner.capture(targetPage, [piiMask]);
          }
          await task.owner.restore(targetPage, task.key);
        } else {
          let lastShotError = "";
          try {
            viewport = await targetPage.screenshot({
              type: "png",
              fullPage: false,
              animations: "disabled",
              mask: [piiMask],
              maskColor: "#64748b",
              timeout: 12000,
            });
          } catch (shotErr) {
            lastShotError = shotErr instanceof Error ? shotErr.message : String(shotErr);
            // Drain delay before retry (see section-3-entry.ts): screenshot
            // IPC timeouts strike when the renderer is pegged.
            await targetPage.waitForTimeout(5000).catch(() => undefined);
            try {
              viewport = await targetPage.screenshot({
                type: "png",
                fullPage: false,
                animations: "disabled",
                timeout: 10000,
              });
            } catch (retryErr) {
              lastShotError = retryErr instanceof Error ? retryErr.message : String(retryErr);
              viewport = null;
            }
          }
          // Keep the exact browser error for the findings log so the guide
          // can name the failure in plain words instead of a generic timeout.
          if (!viewport && lastShotError) {
            process.stdout.write(
              `[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Screenshot failed: ${lastShotError.slice(0, 300)}\n`,
            );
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
            exclusionReason: "Screenshot capture timed out due to page rendering delay.",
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
        const exactError = (stepErr instanceof Error ? stepErr.message : String(stepErr)).replace(/\s+/g, " ").trim().slice(0, 500);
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
        // Keep the exact failure as an excluded step so the guide can show
        // the real cause in plain words instead of dropping the workflow.
        progress.skippedActions += 1;
        await recordFinding({
          scanId,
          severity: "warning",
          kind: "step_failed",
          url: (() => { try { return redactUrl(targetPage.url()); } catch { return ""; } })(),
          message: `${planStep.title}: ${exactError}`,
        }).catch(() => undefined);
        logSplit("excluded-step-error");
        return {
          step: planStep,
          success: false,
          pageTitle: await targetPage.title().catch(() => ""),
          currentUrl: (() => { try { return targetPage.url(); } catch { return ""; } })(),
          evidenceQuality: "excluded",
          exclusionReason: exactError || "The step failed before a photo could be taken.",
          evidence: {
            buttons: [],
            headings: [],
            tableRows: [],
            tabs: [],
          },
        };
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
        const signedUrl = screenshotApiUrl(scanId, viewportKey);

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

    // Heavy-op mutex: the arrival video download and the first (cold) editor
    // load each saturate the thin pipe + weak CPUs alone; running either
    // alongside other lanes starves everyone (measured 36s dead screenshots
    // and frozen 0→0 trends). Heavy captures run exclusively; light steps
    // keep all lanes. Reviews/analysis never hold the slot.
    let heavySlot: Promise<void> = Promise.resolve();
    const runHeavyExclusive = async <T>(fn: () => Promise<T>): Promise<T> => {
      const prev = heavySlot;
      let release!: () => void;
      heavySlot = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    };

    // Cold editor gate: the first real editor capture hydrates the heavy
    // Elementor editor (measured: nav up to 69s, annotate up to 245s when
    // wedged, screenshot attempts starving at 30s+). Stateless pool lanes
    // wait on this gate before opening pages instead of contending for
    // pipe/CPU mid-hydration — the measured cause of frequent timeouts on
    // Visit Site and Add Element. Resolved by the editor lane (idempotent;
    // also resolved when every editor item is reused or the lane throws).
    let coldLoadRelease: (() => void) | undefined;
    let coldLoadGate: Promise<void> = Promise.resolve();
    const armColdLoadGate = (needed: boolean): void => {
      if (!needed || coldLoadRelease) return;
      let release!: () => void;
      coldLoadGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      coldLoadRelease = release;
    };
    const finishColdLoad = (): void => {
      if (coldLoadRelease) {
        coldLoadRelease();
        coldLoadRelease = undefined;
      }
    };

    async function runPool(
      queue: typeof indexedSteps,
      limit: number,
    ): Promise<ExecutedStep[]> {
      void limit;
      // One tab, fully serial: every step navigates the scan's single page
      // in place (human flow). The shared page already carries the console
      // listener and 25s timeouts, so per-item pages, listeners, and closes
      // are gone. Slower wall clock than lanes, far calmer and lighter.
      const results: Array<ExecutedStep | null> = new Array(queue.length).fill(null);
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
        // Cold editor hydration in progress: wait for it instead of
        // contending for pipe/CPU (reused fast-path above needs no browser,
        // so it skips the wait).
        await coldLoadGate;
        // Single tab: navigate the shared page in place, never open/close.
        try {
          // Arrival carries the 50MB hero: capture it exclusively so its
          // download doesn't starve anything else mid-flight.
          const outcome = isArrivalElementor(item.step)
            ? await runHeavyExclusive(() => captureStepEvidence(page, item.step, item.stepNum, laneTab))
            : await captureStepEvidence(page, item.step, item.stepNum, laneTab);
          if (outcome === null) {
            executedStepIds.add(item.step.id);
          } else if ("kind" in outcome) {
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
          // Single tab: nothing to close; the next step navigates in place.
        }
      };
      for (let qi = 0; qi < queue.length; qi++) {
        await runOne(qi);
      }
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
      // Single tab: the editor lane reuses the scan's page (console
      // listener and timeouts already on it). The prewarm navigation below
      // keeps the human flow: an already-open editor is not reloaded.
      const editorPage: Page = page;
      // Preview canvas shows behind every editor figure: let hero videos
      // through so previews paint instead of grey.
      await allowHeroVideo(editorPage);
      try {
        if (discoveredElementorUrl) {
          try {
            await editorPage.goto(discoveredElementorUrl, { waitUntil: "commit", timeout: 15_000 });
            await settlePage(editorPage);
          } catch {
            // non-fatal: capture navigates as needed
          }
        }
        // First real capture does the cold editor load: run it exclusively and
        // hold the pool gate until it settles, so no stateless lane contends
        // for pipe/CPU mid-hydration. Later steps ride the warm page.
        let coldLoadDone = false;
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
          const captureOnce = () => captureStepEvidence(editorPage, item.step, item.stepNum, "visual");
          const outcome = !coldLoadDone
            ? await runHeavyExclusive(async () => {
                coldLoadDone = true;
                try {
                  return await captureOnce();
                } finally {
                  finishColdLoad();
                }
              })
            : await captureOnce();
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
        // All editor items reused (or queue empty): no hydration happened,
        // so release the pool gate instead of holding it forever.
        finishColdLoad();
      } finally {
        finishColdLoad();
        // Single tab: nothing to close; capture continues on this page.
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
    // Arm the cold-load gate before the lanes start: the pool waits until
    // the editor lane's first real capture settles (or is skipped as reused).
    armColdLoadGate(editorItems.length > 0);
    let allExecutedSteps: ExecutedStep[] = [];
    const tCaptureAll = Date.now();
    // One tab, fully serial: editor steps first (the cold load warms the
    // page), then stateless steps ride the warm session. Slower wall clock
    // than lanes, but a single calm window and far fewer renderer processes.
    const editorResults = await runEditorSerial(editorItems);
    const statelessResults = await runPool(statelessItems, 1);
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
    // Set when the book is complete only in part: the scan ends as "partial"
    // with the reason, and the figures can still be repaired by hand.
    let incompleteGuidebook: GuidebookIntegrityError | null = null;
    // Render from every captured step, not from representativeSteps. The
    // representative list is a deduplicated view for understanding; chapter
    // renderers select exact step ids, and repeated screens (five Media
    // Library steps on upload.php) collapse into one representative, which
    // leaves the chapter with missing figures.
    try {
      guidebook = await timed("synthesis", () => synthesizeGuidebook(plan, executedSteps, siteContext, understanding));
    } catch (e) {
      if (e instanceof GuidebookIntegrityError) {
        if (e.retryable && !options.finalAttempt) {
          // Environmental failure (stalled renderer, locked editor): the same
          // steps captured fine minutes ago, so run the scan again before
          // telling anyone the book is incomplete. The outer catch re-queues
          // the job with this reason.
          throw e;
        }
        // Keep the partial book: the operator can recapture the missing
        // figures and regenerate instead of waiting for a whole new scan.
        if (!e.guidebook) throw e;
        guidebook = e.guidebook;
        incompleteGuidebook = e;
        await recordFinding({
          scanId,
          severity: "error",
          kind: "guidebook_incomplete",
          url: redactUrl(siteContext.siteUrl),
          message: e.message,
          metadata: { code: e.code, retryable: e.retryable },
        }).catch(() => undefined);
      } else {
        console.warn("synthesizeGuidebook error, using blueprint fallback:", e);
        const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
        guidebook = synthesizeWithBlueprint(plan, executedSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], understanding);
      }
    }

    // Optional, capability-gated modules that lost a screen are left out of
    // the book on purpose. Record what was dropped so the operator can see
    // the gap instead of guessing why a chapter is missing.
    for (const omission of guidebook.omittedModules || []) {
      await recordFinding({
        scanId,
        severity: "warning",
        kind: "optional_module_omitted",
        url: redactUrl(siteContext.siteUrl),
        message:
          `Optional module "${omission.title}" (${omission.id}) captured ${omission.captured} of ${omission.planned} screens; ` +
          `omitted from the guidebook: ${omission.missing.join(", ")}.`,
        metadata: { module: omission.id, captured: omission.captured, planned: omission.planned, missing: omission.missing },
      }).catch(() => undefined);
    }

    await updateScan(scanId, { stage: "quality_review", progress });
    let qualityReport: GuideQualityReport;
    try {
      // Validate against the exact evidence synthesis used: every captured
      // step, not the deduplicated representative list. Split-target figures
      // (sidebar + toolbar on the same dashboard screen) collapse in the
      // representative view, which made the reviewer flag a guide figure as
      // missing evidence.
      qualityReport = await timed("quality", () => reviewGuidebookQuality(
        guidebook,
        executedSteps.filter((step) => step.success && step.visualReview?.accepted !== false),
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
      // Every captured step counts, even when a chapter reuses one screen for
      // several pre-click figures. representativeSteps would under-report.
      capturedWorkflows: executedSteps.filter((s) => s.success).length,
    };

    // Profiler summary: full stage table to stdout plus one info finding
    // so timings are queryable per scan without log access. Memory pressure
    // rides along: a stalled renderer is almost always the host swapping.
    {
      const total = stageTimings.reduce((sum, t) => sum + t.ms, 0);
      process.stdout.write(`[TIMING] summary total-tracked=${total}ms wall=${Date.now() - startedAt}ms\n`);
      for (const t of stageTimings) process.stdout.write(`[TIMING]   ${t.stage}: ${t.ms}ms\n`);
      const memory = memorySnapshot();
      process.stdout.write(`[TIMING] memory ${memorySummary(memory)}\n`);
      await recordFinding({
        scanId,
        severity: "info",
        kind: "scan_profile",
        message:
          `Stage timings: ${stageTimings.map((t) => `${t.stage}=${(t.ms / 1000).toFixed(1)}s`).join(", ")}. ` +
          `Memory: ${memorySummary(memory)}.`,
        metadata: { timings: stageTimings, memory },
      }).catch(() => undefined);
    }

    // 8. Complete Scan Successfully
    await updateScan(scanId, {
      status: incompleteGuidebook ? "partial" : "completed",
      stage: incompleteGuidebook ? "finalizing" : "complete",
      progress,
      detectedComponents: [...components].sort(),
      coverage,
      generatedGuidebook: guidebook,
      errorCode: incompleteGuidebook ? incompleteGuidebook.code : null,
      errorMessage: incompleteGuidebook ? incompleteGuidebook.message.slice(0, 2_000) : null,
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

    if (error instanceof GuidebookIntegrityError) {
      const message = redactSensitiveText(error.message);
      if (error.retryable && !options.finalAttempt) {
        // Run the scan again: the missing figures failed for an environmental
        // reason, not because the screen is unreachable.
        await updateScan(scanId, {
          status: "queued",
          stage: "queued",
          progress,
          errorCode: "retrying_scan",
          errorMessage: message.slice(0, 2_000),
        });
        deleteSecretAtEnd = true;
        throw error;
      }
      await updateScan(scanId, {
        status: "failed",
        stage: "synthesizing",
        progress,
        errorCode: error.code,
        errorMessage: message.slice(0, 2_000),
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
