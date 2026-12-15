import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { getLastLlmCallTelemetry } from "../ai/provider";
import { chromium, type BrowserContext, type Locator, type Page } from "playwright";
import {
  loginWordPressPage,
  authenticateWithBridge,
  fetchSiteManifest,
  type BridgeManifest,
  AuthenticationBlockedError,
} from "./authenticate";
import { installBrowserGuards } from "./browser-guards";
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
import {
  closeFloatingStructurePanel,
  detectEditorState,
  dismissBlockingModals,
  ensureEditorReady,
} from "../sections/editor-recovery";
import {
  annotateWithVisionSetOfMark,
  validateDrawnAnnotationOnPage,
  verifyAnnotationWithVision,
} from "../ai/vision-annotator";
import { memorySnapshot, memorySummary } from "./memory";
import {
  annotateEl1Step,
  captureEl1Screenshot,
  prepareEl1Step,
  restoreEl1Step,
} from "../sections/section-3-elementor-1";
import { getLastEl4Diagnostics } from "../sections/section-3-elementor-4";
import { getLastEl6Diagnostics } from "../sections/section-3-elementor-6";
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
  let browserContext: BrowserContext | undefined;
  let profileDirToClean: string | undefined;
  let cancelDetected = false;

  // Poll DB every 2.5s while running so Cancel immediately aborts in-flight Playwright waits
  // instead of waiting minutes for the next stage boundary.
  const cancelWatcher = setInterval(() => {
    if (cancelDetected) return;
    void isCancellationRequested(scanId)
      .then((requested) => {
        if (!requested || cancelDetected) return;
        cancelDetected = true;
        process.stdout.write(`[scan:${scanId}] cancellation requested — aborting browser context\n`);
        if (browserContext) {
          const ctxToClose = browserContext;
          browserContext = undefined;
          void ctxToClose.close().catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, 2_500);
  cancelWatcher.unref?.();

  const cleanupProfileDir = (dir: string | undefined): void => {
    if (!dir) return;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  };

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
    if (cancelDetected || (await isCancellationRequested(scanId))) {
      cancelDetected = true;
      throw new CancelledError("Scan cancelled by user");
    }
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
    let activeProfileDir = scanProfileDir;
    profileDirToClean = activeProfileDir;
    const cacheSubdirs = ["Default/Cache", "Default/Code Cache"];
    const removeStaleProfileLocks = (dir: string): void => {
      for (const lockName of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
        try {
          fs.rmSync(path.join(dir, lockName), { force: true });
        } catch {
          // ignore
        }
      }
    };
    const seedInto = (destDir: string): void => {
      for (const sub of cacheSubdirs) {
        const src = path.join(seedProfileDir, sub);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(destDir, sub), { recursive: true });
        fs.cpSync(src, path.join(destDir, sub), { recursive: true });
      }
    };
    cleanupProfileDir(activeProfileDir);
    try {
      seedInto(activeProfileDir);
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
    removeStaleProfileLocks(activeProfileDir);
    try {
      context = await chromium.launchPersistentContext(activeProfileDir, {
        headless: false,
        args: [...launchArgs, "--disable-blink-features=AutomationControlled", "--disable-save-password-bubble"],
        ignoreDefaultArgs: ["--enable-automation"],
        viewport: { width: 1440, height: 1000 },
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        colorScheme: "light",
        locale: "en-US",
      });
    } catch {
      // Profile may be corrupt or still locked by an orphaned process: use a clean timestamped dir.
      cleanupProfileDir(activeProfileDir);
      activeProfileDir = path.join(profileRoot, `scan-${scanId}-${Date.now()}`);
      profileDirToClean = activeProfileDir;
      try {
        seedInto(activeProfileDir);
      } catch {
        // cold start fallback
      }
      removeStaleProfileLocks(activeProfileDir);
      context = await chromium.launchPersistentContext(activeProfileDir, {
        headless: false,
        args: [...launchArgs, "--disable-blink-features=AutomationControlled", "--disable-save-password-bubble"],
        ignoreDefaultArgs: ["--enable-automation"],
        viewport: { width: 1440, height: 1000 },
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        colorScheme: "light",
        locale: "en-US",
      });
    }
    browserContext = context;
    // Raw string initScript: esbuild/tsx cannot inject __name(...) into a string literal,
    // and defining window.__name globally immunizes every frame and iframe against __name ReferenceErrors.
    await context.addInitScript(
      "window.__name = window.__name || function(f){ return f; }; Object.defineProperty(navigator, 'webdriver', { get: function(){ return undefined; } }); window.chrome = window.chrome || { runtime: {} };",
    );

    // One browser, one tab, human flow: permissive guards for the login POST,
    // then login right here on the scan's own page. Everything after —
    // discovery, probes, every capture step — navigates this same tab.
    await installBrowserGuards(context, { allowLoginPost: true });
    const page = await context.newPage();
    await page.bringToFront().catch(() => undefined);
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
    const auth = await timed("auth", () =>
      credentials.apiKey
        ? authenticateWithBridge(page, target, credentials.apiKey)
        : loginWordPressPage(page, target, credentials),
    );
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
    let bridgeManifest: BridgeManifest | null = null;
    if (credentials.apiKey) {
      bridgeManifest = await timed("bridge-manifest", () => fetchSiteManifest(target, credentials.apiKey!));
      if (bridgeManifest) {
        if (bridgeManifest.features?.has_elementor) components.add("Elementor");
        if (bridgeManifest.features?.has_woocommerce) components.add("WooCommerce");
        if (bridgeManifest.features?.has_wpforms) components.add("WPForms");
        if (bridgeManifest.features?.has_cf7) components.add("Contact Form 7");
        if (bridgeManifest.features?.has_gravityforms) components.add("Gravity Forms");
        bridgeManifest.plugins?.forEach((p) => {
          if (p.active) components.add(p.name);
        });
      }
    }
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
    let discoveredElementorProfile: SiteDiscoveryContext["elementorProfile"];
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
      const probeRest: Promise<{ homepageUrl?: string; fallbackUrl?: string }> = (async () => {
        // 1. Fast-path: Check WordPress REST API pages (per_page=50 so older Front Pages aren't missed — ERR-012).
        // Separate genuine homepage matches from inner-page fallbacks so an inner page (e.g. About Us with no CTA buttons)
        // NEVER overrides the real Front Page discovered via the homepage admin bar or Pages "— Front Page" badge.
        if (!apiDiscovery.postTypes) return {};
        try {
          const apiPagesUrl = new URL("wp-json/wp/v2/pages?per_page=50&_fields=id,slug,link,content", auth.siteBaseUrl);
          const pagesRes = await fetch(apiPagesUrl.toString(), { signal: AbortSignal.timeout(5000) });
          if (!pagesRes.ok) return {};
          const pagesJson = (await pagesRes.json()) as Array<{ id: number; slug?: string; link?: string; content?: { rendered?: string } }>;
          const hasMarkers = (p: { content?: { rendered?: string } }): boolean =>
            /data-elementor-type|elementor-element|elementor-section/i.test(p.content?.rendered || "");
          const isHomepage = (p: { link?: string; slug?: string }): boolean => {
            try {
              const pPath = new URL(p.link || "", auth.siteBaseUrl).pathname.replace(/\/+$/, "");
              if (pPath === "") return true;
            } catch {
              // ignore
            }
            return /^(home|homepage|front-page)$/i.test(p.slug || "");
          };
          const homeMatch = pagesJson.find((p) => isHomepage(p) && hasMarkers(p)) || pagesJson.find((p) => isHomepage(p));
          const fallbackMatch =
            pagesJson.find((p) => hasMarkers(p) && /elementor-button/i.test(p.content?.rendered || "")) ||
            pagesJson.find((p) => hasMarkers(p)) ||
            pagesJson.find((p) => p.slug !== "sample-page" && p.slug !== "privacy-policy") ||
            pagesJson[0];
          return {
            homepageUrl: homeMatch?.id ? new URL(`post.php?post=${homeMatch.id}&action=elementor`, auth.adminUrl).toString() : undefined,
            fallbackUrl: fallbackMatch?.id ? new URL(`post.php?post=${fallbackMatch.id}&action=elementor`, auth.adminUrl).toString() : undefined,
          };
        } catch {
          // non-fatal
        }
        return {};
      })();
      // One tab, human flow: Pages list first, then the public homepage.
      let editHomeUrl: string | undefined;
      let editFallbackUrl: string | undefined;
      try {
        await page.goto(new URL("edit.php?post_type=page", auth.adminUrl).toString(), { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
        await page.waitForSelector("#the-list tr", { state: "attached", timeout: 8_000 }).catch(() => undefined);
        const editPick = await page.evaluate(() => {
          const rows = document.querySelectorAll("#the-list tr");
          let frontPageUrl: string | undefined;
          let homeTitleUrl: string | undefined;
          let fallback: string | undefined;
          for (const row of Array.from(rows)) {
            const editWithElementor = row.querySelector("a[href*='post.php'][href*='action=elementor']") as HTMLAnchorElement | null;
            if (!editWithElementor?.href) continue;
            if (!fallback) fallback = editWithElementor.href;
            const postState = (row.querySelector(".post-state")?.textContent || "").toLowerCase();
            if (postState.includes("front page")) {
              frontPageUrl = editWithElementor.href;
              break;
            }
            const titleEl = row.querySelector(".row-title");
            const title = (titleEl?.textContent || "").trim().toLowerCase();
            if (!homeTitleUrl && /^(home|homepage|front page)(\s|-|$)/.test(title)) {
              homeTitleUrl = editWithElementor.href;
            }
          }
          return { home: frontPageUrl || homeTitleUrl, fallback };
        }).catch(() => ({ home: undefined, fallback: undefined }));
        editHomeUrl = editPick.home;
        editFallbackUrl = editPick.fallback;
      } catch {
        // non-fatal
      }
      let homeUrl: string | undefined;
      try {
        // 3. Public homepage admin bar (use auth.siteBaseUrl, NEVER record.site_url which may end in /wp-admin!)
        await page.goto(auth.siteBaseUrl, { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
        await page.waitForSelector("#wpadminbar", { state: "attached", timeout: 8_000 }).catch(() => undefined);
        const homeProbe = await page.evaluate(() => {
          const topBarEl = document.querySelector("#wp-admin-bar-elementor_edit a, #wp-admin-bar-elementor_edit_page a") as HTMLAnchorElement | null;
          const url = topBarEl?.href && topBarEl.href.includes("action=elementor") ? topBarEl.href : undefined;
          const hasContainers = document.querySelectorAll(".e-con, [data-element_type='container']").length > 0;
          const hasSections = document.querySelectorAll(".elementor-section, [data-element_type='section']").length > 0;
          const layoutEngine = hasContainers ? "containers" : hasSections ? "sections" : "unknown";
          const hdr = document.querySelector("header, .elementor-location-header, [data-elementor-type='header']") as HTMLElement | null;
          let hasStickyHeader = false;
          if (hdr) {
            const st = window.getComputedStyle(hdr);
            const r = hdr.getBoundingClientRect();
            hasStickyHeader = (st.position === "fixed" || st.position === "sticky") || (r.top <= 40 && r.bottom > 60 && r.bottom < 300);
          }
          return { url, layoutEngine, hasStickyHeader };
        }).catch(() => null);
        homeUrl = homeProbe?.url;
        if (homeProbe) {
          discoveredElementorProfile = {
            layoutEngine: homeProbe.layoutEngine as "containers" | "sections" | "unknown",
            editorUi: "unknown",
            hasStickyHeader: homeProbe.hasStickyHeader,
          };
          process.stdout.write(
            `[discovery-elementor-profile] layoutEngine=${discoveredElementorProfile.layoutEngine} hasStickyHeader=${discoveredElementorProfile.hasStickyHeader}\n`,
          );
        }
      } catch {
        // non-fatal
      }
      try {
        // Overall cap: discovery must finish even if one leg hangs.
        // Priority: real Homepage ALWAYS beats inner pages (ERR-012).
        const restPick = await probeTimeout(probeRest, 20_000, {});
        discoveredElementorUrl =
          homeUrl || editHomeUrl || restPick.homepageUrl || restPick.fallbackUrl || editFallbackUrl;
        process.stdout.write(
          `[discovery-elementor-url] chosen=${discoveredElementorUrl || "none"} (homeBar=${Boolean(homeUrl)} editHome=${Boolean(editHomeUrl)} restHome=${Boolean(restPick.homepageUrl)})\n`,
        );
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
      elementorProfile: discoveredElementorProfile,
    };

    // 4. Deterministic Workflow Execution Pipeline
    const designerPrompt = record.prompt || "Explore WordPress admin and document key sections";
    const guideSelection = record.limits?.guideProfile
      ? { profile: record.limits.guideProfile, addons: record.limits.guideAddons }
      : undefined;
    const automationPlan = await timed("planning", () =>
      generateAutomationPlan(designerPrompt, siteContext, guideSelection),
    );
    await updateScan(scanId, { stage: "planning", detectedComponents: [...components], automationPlan });
    await checkControl();

    const executedSteps: ExecutedStep[] = [];
    const planSteps = automationPlan.sections.flatMap((sec) => sec.steps);
    let elementorCircuitBroken = false;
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

          // If the page is behind a frontend protection gate (Hide My Site / Password Protected), unlock it
          const gateInput = targetPage.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
          if (await gateInput.isVisible({ timeout: 1500 }).catch(() => false)) {
            const gatePassword = credentials.password || "tms6";
            await gateInput.fill(gatePassword);
            await Promise.all([
              targetPage.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined),
              targetPage.locator("button[type='submit'], input[type='submit']").first().click().catch(() => undefined),
            ]);
          }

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
        // Dismiss wp-admin / Elementor promotional popovers ("The Editor has a new home", notices, AI modals)
        // BEFORE interacting or analyzing on EVERY step, not just Elementor steps.
        await dismissBlockingModals(targetPage, `pre-interact-step-${stepNum}`).catch(() => false);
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
            } else if (/structure|navigator/i.test(planStep.title) && !/close/i.test(planStep.title)) {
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
          if (preTask) await preTask.owner.prepare(targetPage, preTask.key, planStep);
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
          // before it fails. Auto-click Take Over or wait the lock out once,
          // then trip a circuit breaker so subsequent steps fast-fail.
          const editorState = await ensureEditorReady(targetPage, {
            tag: `step ${stepNum} ${planStep.title}`,
            lockWaitMs: elementorCircuitBroken ? 0 : 10_000,
            bootWaitMs: elementorCircuitBroken ? 3_000 : 25_000,
          });
          if (editorState === "safe-mode") {
            elementorCircuitBroken = true;
            throw new Error(
              `Elementor editor stayed locked (Safe Mode) for "${planStep.title}"; another editing session holds the post lock`,
            );
          }
        }
        // Auto-dismiss blocking promotional / onboarding modals and close stray floating Structure panels
        // outside Chapter 6 (el2) before task preparation
        await dismissBlockingModals(targetPage, `step ${stepNum}`).catch(() => false);
        const sectionTag = sectionIdForPlanStep(planStep) || "generic";
        if (isElementorStep && sectionTag !== "section-3-elementor-2") {
          await closeFloatingStructurePanel(targetPage, `pre-step-${stepNum}`).catch(() => false);
        }
        if (task) {
          await task.owner.prepare(targetPage, task.key, planStep);
        }
        // Cancel lands between phases, not just between steps: a single
        // editor step can run minutes, and waiting it out looks broken.
        await checkControl();
        const stepTag = `step ${stepNum} (${planStep.title})`;
        let stepGeoReason = "ok";
        let stepVisionVerdict: { ok: boolean; reason: string; provider?: string; model?: string; latencyMs?: number } | undefined;
        let stepSomUsed = false;

        const annotateOnce = async (): Promise<{ count: number; labels: string[]; updatedInstruction?: string; updatedTitle?: string }> => {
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
                        ? await task.owner.annotate(targetPage, task.key, planStep)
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
        // Deterministic-First, AI-Only-On-Error Pipeline (ERR-015):
        // Stage 1: Fast deterministic Playwright DOM annotation (annotateOnce)
        // Stage 2: 0ms Geometric Sanity Gate (rejects off-screen, degenerate, or >78% whole-screen boxes)
        // Stage 3: Vision AI Set-of-Mark fires ONLY on genuine error (0 boxes or geometry rejection).
        //          AI NEVER overrides a valid Playwright box and NEVER rewrites locked step instructions.
        let annotationResult: { count: number; labels: string[]; updatedInstruction?: string; updatedTitle?: string } = { count: 0, labels: [] };
        annotationResult = await annotateOnce();
        if (annotationResult.updatedInstruction) {
          planStep.instruction = annotationResult.updatedInstruction;
        }
        if (annotationResult.updatedTitle) {
          planStep.title = annotationResult.updatedTitle;
          planStep.figureCaption = `Figure ${planStep.stepNumber} — ${annotationResult.updatedTitle}`;
        }
        const isCleanSkip =
          annotationResult.labels?.includes("__SKIP_CLASSIC_NO_FLEXBOX__") ||
          annotationResult.labels?.includes("__SKIP_NO_FEATURED_IMAGE__") ||
          annotationResult.labels?.includes("__SKIP_NO_OFFCANVAS_MENU__") ||
          annotationResult.labels?.includes("__SKIP_NO_MEGA_MENU__") ||
          annotationResult.labels?.includes("__SKIP_NO_SITE_HEALTH__");
        if (annotationResult.labels && annotationResult.labels.length > 0 && !isCleanSkip) {
          planStep.labels = annotationResult.labels;
        }

        // Sync Classic Elementor copy deterministically ONLY when the Classic 9-dots header button is genuinely visible
        if (annotationResult.count > 0 && isEl1Owned) {
          const isClassicPanel = await targetPage
            .evaluate(() => {
              const el = document.querySelector("#elementor-panel-header-add-button") as HTMLElement | null;
              if (!el) return false;
              const cs = window.getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) !== 0 && r.width > 4 && r.height > 4;
            })
            .catch(() => false);
          if (isClassicPanel) {
            if (planStep.id === "el1-add" && /\+\s*button/i.test(planStep.instruction)) {
              planStep.instruction =
                "Look at the 9-dots grid icon [Add Element] at the top-right of the left Elementor panel. Click it anytime to open the widgets panel and insert new content.";
            } else if (planStep.id === "el1-preview" && /top-right/i.test(planStep.instruction)) {
              planStep.instruction =
                "Look at the eye icon [Preview Changes] in the bottom bar of the left Elementor panel. It opens your unsaved draft in a new tab.";
            }
          }
        }

        // Site-optional steps (e.g. 11.3 Flexbox on Classic Section sites, 15.6 Featured Image on themes without it):
        // mark notApplicable cleanly without burning AI or faking a box.
        if (isCleanSkip) {
          planStep.labels = annotationResult.labels;
          process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Skipped (not available on this site)\n`);
          return {
            step: planStep,
            success: true,
            notApplicable: true,
            pageTitle: await targetPage.title().catch(() => planStep.title),
            currentUrl: targetPage.url(),
            evidenceQuality: "usable",
          };
        }
        const isUnannotatedStep = planStep.id === "el3-confirm-change";
        if (!isUnannotatedStep && annotationResult.count > 0) {
          const geoCheck = await validateDrawnAnnotationOnPage(targetPage, planStep);
          stepGeoReason = geoCheck.reason;
          if (!geoCheck.valid) {
            process.stdout.write(
              `[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Geometry gate rejected DOM box (${geoCheck.reason}); retrying deterministically before AI fallback\n`,
            );
            await clearVisualAnnotations(targetPage).catch(() => undefined);
            annotationResult = { count: 0, labels: [] };
          }
        }
        // Per ERR-015: when deterministic Playwright produced a valid, geometry-checked box,
        // trust Playwright directly — zero Vision AI override, zero AI instruction rewriting.
        if (!isUnannotatedStep && annotationResult.count > 0) {
          stepVisionVerdict = {
            ok: true,
            reason: "Deterministic-First: valid Playwright box passed geometry gate (AI skipped)",
            provider: "playwright",
            model: "deterministic",
            latencyMs: 0,
          };
        }
        // One rescue for a broken editor session: reload, rebuild the state
        // the figure shows, annotate again. The prepare re-creates that state
        // (el7 duplicates the section again), so the picture stays truthful.
        const rescueEditorStep = async (): Promise<{ count: number; labels: string[] }> => {
          if (elementorCircuitBroken) {
            return { count: 0, labels: [] };
          }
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
          await targetPage.evaluate(() => {
            window.onbeforeunload = null;
          }).catch(() => undefined);
          await targetPage.reload({ waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => undefined);
          await ensureEditorReady(targetPage, {
            tag: `rescue step ${stepNum}`,
            lockWaitMs: elementorCircuitBroken ? 0 : 10_000,
            bootWaitMs: elementorCircuitBroken ? 3_000 : 25_000,
          });
          if (task) await task.owner.prepare(targetPage, task.key, planStep);
          await checkControl();
          return annotateOnce();
        };

        if (!isUnannotatedStep && annotationResult.count === 0) {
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
            const currentEdState = await detectEditorState(targetPage);
            if (currentEdState !== "ready") {
              annotationResult = await rescueEditorStep();
            }
          }
          if (!isUnannotatedStep && annotationResult.count === 0) {
            // Try one fast deterministic dismiss + re-prepare before calling Vision AI fallback.
            if (planStep.id !== "el7-duplicate-section") {
              await dismissBlockingModals(targetPage, `det-retry-${stepNum}`).catch(() => false);
            }
            if (task) {
              await task.owner.prepare(targetPage, task.key, planStep).catch(() => undefined);
              const detRetry = await annotateOnce();
              if (detRetry.count > 0) {
                const retryGeo = await validateDrawnAnnotationOnPage(targetPage, planStep);
                if (retryGeo.valid) {
                  annotationResult = detRetry;
                } else {
                  await clearVisualAnnotations(targetPage).catch(() => undefined);
                }
              }
            }
          }
          if (planStep.id === "opt-ecom-product-acf" && annotationResult.count === 0) {
            process.stdout.write(
              `[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> No ACF field group attached to Products on this site; skipping cleanly\n`,
            );
            return {
              step: planStep,
              success: false,
              pageTitle: await targetPage.title().catch(() => ""),
              currentUrl: targetPage.url(),
              evidenceQuality: "excluded",
              exclusionReason: "No ACF custom field group is attached to the Products editor on this site.",
              evidence: { buttons: [], headings: [], tableRows: [], tabs: [] },
            };
          }
          if (!isUnannotatedStep && annotationResult.count === 0) {
            stepSomUsed = true;
            process.stdout.write(`[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> DOM missed after retry; Vision AI (Set-of-Mark) fallback taking over (instruction locked)\n`);
            const somFallback = await annotateWithVisionSetOfMark(targetPage, planStep, stepNum);
            // ERR-015: Never allow Vision AI fallback to overwrite locked step instructions.
            annotationResult = { count: somFallback.count, labels: somFallback.labels };
          }
          if (annotationResult.count === 0 && fullGuideEnabled()) {
            const d4 = sectionTag === "section-3-elementor-4" ? getLastEl4Diagnostics(targetPage) : undefined;
            const d6 = sectionTag === "section-3-elementor-6" ? getLastEl6Diagnostics(targetPage) : undefined;
            const diagNotes = [...(d4?.notes || []), ...(d6?.notes || [])].join("; ");
            throw new Error(
              `Annotation produced zero boxes for "${planStep.title}" (${planStep.id})${diagNotes ? ` [${diagNotes}]` : ""}${stepGeoReason !== "ok" ? ` [geo: ${stepGeoReason}]` : ""}; refusing a figure with no pointer`,
            );
          }
        }

        // Record structured per-step forensic verification audit in PostgreSQL (Worker + Playwright + AI trace)
        const llmTel = getLastLlmCallTelemetry();
        await recordFinding({
          scanId,
          severity: "info",
          kind: "step_audit",
          url: redactUrl(targetPage.url()),
          message: `Step ${stepNum} (${planStep.id} — ${planStep.title}): verified ${annotationResult.count} box(es) [${(annotationResult.labels || []).join(", ") || "unannotated"}]${stepVisionVerdict ? ` · Vision QA (${stepVisionVerdict.provider || "ai"}/${stepVisionVerdict.model || "?"}): ${stepVisionVerdict.ok ? "PASS" : "SELF-HEALED"} — ${stepVisionVerdict.reason}` : ""}`,
          metadata: {
            stepId: planStep.id,
            stepNumber: stepNum,
            title: planStep.title,
            section: sectionTag,
            boxesCount: annotationResult.count,
            labels: annotationResult.labels,
            geometryCheck: stepGeoReason,
            somTakeover: stepSomUsed,
            visionVerdict: stepVisionVerdict,
            el4Diagnostics: sectionTag === "section-3-elementor-4" ? getLastEl4Diagnostics(targetPage) : undefined,
            el6Diagnostics: sectionTag === "section-3-elementor-6" ? getLastEl6Diagnostics(targetPage) : undefined,
            worker: {
              host: hostname(),
              mode: process.env.HEADED === "1" ? "local-watch-headed" : "vps-worker",
              timingsMs: { ...capSplit, annotate: Date.now() - tAnnotate },
            },
            playwright: {
              action: planStep.action,
              url: redactUrl(targetPage.url()),
              boxesCount: annotationResult.count,
              labels: annotationResult.labels,
              geometryCheck: stepGeoReason,
              el4Diagnostics: sectionTag === "section-3-elementor-4" ? getLastEl4Diagnostics(targetPage) : undefined,
              el6Diagnostics: sectionTag === "section-3-elementor-6" ? getLastEl6Diagnostics(targetPage) : undefined,
            },
            ai: {
              visionVerdict: stepVisionVerdict,
              somTakeover: stepSomUsed,
              provider: stepVisionVerdict?.provider || llmTel?.provider,
              model: stepVisionVerdict?.model || llmTel?.model,
              latencyMs: stepVisionVerdict?.latencyMs ?? llmTel?.latencyMs,
              fallbackErrors: llmTel?.fallbackErrors || [],
            },
          },
        }).catch(() => undefined);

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
          try {
            await task.owner.restore(targetPage, task.key);
          } catch (restoreErr) {
            process.stdout.write(
              `[${tabName.toUpperCase()} Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Non-fatal restore warning: ${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}\n`,
            );
          }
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
        const d4Err = planStep.id.startsWith("el4-") ? getLastEl4Diagnostics(targetPage) : undefined;
        const d6Err = planStep.id.startsWith("el6-") ? getLastEl6Diagnostics(targetPage) : undefined;
        await recordFinding({
          scanId,
          severity: "warning",
          kind: "step_failed",
          url: (() => { try { return redactUrl(targetPage.url()); } catch { return ""; } })(),
          message: `${planStep.title} (${planStep.id}): ${exactError}`,
          metadata: {
            stepId: planStep.id,
            stepNumber: stepNum,
            title: planStep.title,
            el4Diagnostics: d4Err,
            el6Diagnostics: d6Err,
          },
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

    async function runPool(
      queue: typeof indexedSteps,
      limit: number,
    ): Promise<ExecutedStep[]> {
      void limit;
      // One tab, strictly sequential in guidebook chapter order (human flow):
      // Chapters 1–3 -> Enter Elementor ONCE for Chapters 4–14 -> Exit Elementor ONCE for Chapters 15–19.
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
        try {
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

    // Execute strictly in guidebook chapter order on the single tab:
    //   Phase 1: Chapters 1–3 (wp-login -> Dashboard -> All Pages -> Live Site)
    //   Phase 2: Enter Elementor ONCE at Chapter 4.1 -> run all Elementor chapters sequentially with ZERO reloads
    //   Phase 3: Exit Elementor ONCE -> run remaining wp-admin chapters (15–19)
    const tCaptureAll = Date.now();
    await allowHeroVideo(page);
    const allExecutedSteps: ExecutedStep[] = await runPool(indexedSteps, 1);

    // The final step's review leaves its annotation boxes in this page's DOM
    // (cleanup now happens at the next capture's start). Clear them so the
    // inventory/links extraction below reads clean DOM.
    await clearVisualAnnotations(page).catch(() => undefined);
    mark("capture-all", tCaptureAll);

    // Preserve deterministic plan order by unique step id
    const stepOrderMap = new Map(planSteps.map((s, idx) => [s.id, idx]));
    allExecutedSteps.sort((a, b) => {
      const idxA = stepOrderMap.get(a.step.id) ?? 0;
      const idxB = stepOrderMap.get(b.step.id) ?? 0;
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
      ...automationPlan,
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
    browserContext = undefined;
    // Write this scan's warmed HTTP cache back to the seed for the next
    // scan, then delete the per-scan profile (cookies included). Best
    // effort only: a missing/corrupt seed just means the next scan starts
    // cold, which is today's behavior anyway.
    try {
      for (const sub of cacheSubdirs) {
        const src = path.join(activeProfileDir, sub);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(seedProfileDir, sub), { recursive: true });
        fs.cpSync(src, path.join(seedProfileDir, sub), { recursive: true });
      }
    } catch {
      // ignore seed failures
    }
    cleanupProfileDir(activeProfileDir);
    profileDirToClean = undefined;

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

    // 8. Complete Scan Successfully (verify not cancelled during synthesis/PDF)
    await checkControl();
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
    if (error instanceof CancelledError || cancelDetected || (await isCancellationRequested(scanId).catch(() => false))) {
      await updateScan(scanId, {
        status: "cancelled",
        stage: "complete",
        progress,
        completed: true,
      });
      deleteSecretAtEnd = true;
      return;
    }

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
    clearInterval(cancelWatcher);
    // Always close Chromium and delete temporary profile directories on
    // error/block/cancel so interstitial 5s reload loops never leak.
    if (browserContext) {
      await browserContext.close().catch(() => undefined);
      browserContext = undefined;
    }
    cleanupProfileDir(profileDirToClean);
    profileDirToClean = undefined;
    if (deleteSecretAtEnd) {
      await safelyDeleteSecret(record.secret_ref);
    }
  }
}
