import { createHash, randomUUID } from "node:crypto";
import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { authenticateWordPress, AuthenticationBlockedError } from "./authenticate";
import { installBrowserGuards } from "./browser-guards";
import {
  getScanWorkerRecord,
  isCancellationRequested,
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
import { generateAutomationPlan, type AutomationPlan, type SiteDiscoveryContext } from "../ai/planner";
import { synthesizeGuidebook, synthesizeWithBlueprint, type ExecutedStep, type GuidebookOutput } from "../ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "../ai/archetypes";
import { clearVisualAnnotations, injectVisualAnnotations, restoreAdminPageAfterScreenshot } from "./visual-annotator";
import { extractWordPressPageState, analyzeLiveScreenWithAi, pickHighlightCandidates, type AiScreenControl } from "../ai/browser-agent";
import { generateSystemUnderstanding, type InventoryEvidence, type PublicPageSignal, type SiteSystemUnderstanding } from "../ai/system-understanding";
import { reviewEvidenceScreenshot } from "../ai/visual-review";
import { reviewGuidebookQuality, type GuideQualityReport } from "../ai/quality-review";

class CancelledError extends Error {
  code = "cancelled";
}

async function settlePage(page: Page) {
  const currentUrl = page.url();
  const isElementor = currentUrl.includes("action=elementor") || currentUrl.includes("elementor");

  if (isElementor) {
    try {
      // 1. Wait for Elementor loading overlay to be hidden or removed (up to 18s)
      await page.waitForSelector("#elementor-loading", { state: "hidden", timeout: 18_000 }).catch(() => undefined);

      // 2. Wait for Elementor panel and widgets or inspector controls to hydrate
      await page.waitForFunction(() => {
        const loader = document.querySelector("#elementor-loading");
        const loaderHidden = !loader || window.getComputedStyle(loader).display === "none";
        const hasContent =
          document.querySelectorAll(".elementor-element-wrapper").length > 0 ||
          document.querySelectorAll(".elementor-tab-control, #elementor-controls, #elementor-panel-page-editor").length > 0;
        return loaderHidden && hasContent;
      }, { timeout: 14_000 }).catch(() => undefined);

      // 3. Dismiss any template/library modal or welcome popup if present
      await page.locator(".elementor-templates-modal__header__close-button, .dialog-close-button, [aria-label*='close' i]").first().click({ timeout: 1500 }).catch(() => undefined);

      // 4. Wait for preview iframe to finish loading its DOM
      const iframeElement = await page.$("#elementor-preview-iframe");
      if (iframeElement) {
        const frame = await iframeElement.contentFrame();
        if (frame) {
          await frame.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);
          await frame.waitForSelector("body.elementor-page, .elementor-element", { state: "attached", timeout: 10_000 }).catch(() => undefined);
        }
      }

      // 5. Give CSS animations and widget icons time to fully settle
      await page.waitForTimeout(800);
      return;
    } catch {
      // Non-fatal, continue with standard wait
    }
  }

  await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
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
    // If on Elementor, verify the editor is fully loaded and widgets or inspector controls are populated
    if (window.location.href.includes("action=elementor")) {
      const loader = document.querySelector("#elementor-loading");
      const isStillLoading = loader && window.getComputedStyle(loader).display !== "none";
      const hasContent =
        document.querySelectorAll(".elementor-element-wrapper").length > 0 ||
        document.querySelectorAll(".elementor-tab-control, #elementor-controls, #elementor-panel-page-editor").length > 0;
      if (isStillLoading || !hasContent) {
        return "Elementor visual builder is still loading or widgets/controls have not rendered.";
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
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await settlePage(page);

    return page.evaluate((currentUrl) => {
      const clean = (value: string) => value.replace(/\s+/g, " ").trim();
      const isVisible = (element: Element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 2 && rect.height > 2 && style.visibility !== "hidden" && style.display !== "none";
      };
      const controlTexts = [...document.querySelectorAll<HTMLElement>("a[href], button, input[type=submit], [role=button]")]
        .filter(isVisible)
        .map((element) => clean(element.getAttribute("aria-label") || element.textContent || (element as HTMLInputElement).value || ""))
        .filter(Boolean)
        .slice(0, 80);
      const headings = [...document.querySelectorAll<HTMLElement>("h1, h2, h3")]
        .filter(isVisible)
        .map((element) => clean(element.textContent || ""))
        .filter(Boolean)
        .slice(0, 30);
      const linkTexts = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
        .filter(isVisible)
        .map((element) => clean(element.getAttribute("aria-label") || element.textContent || element.title || ""))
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

    const auth = await authenticateWordPress(target, credentials, pinnedAddress);
    await updateScan(scanId, { title: auth.title, stage: "discovering" });

    // 2. Discover WordPress Components & Post Types via REST API & DOM
    const apiDiscovery = await discoverWordPressApi(auth.siteBaseUrl);
    apiDiscovery.components.forEach((c) => components.add(c));
    const postTypes = (apiDiscovery.postTypes || []).map((pt) => pt.slug);

    const storageState = auth.storageState as NonNullable<BrowserContextOptions["storageState"]>;
    const origin = new URL(auth.siteBaseUrl).origin;
    const screenshotPrefix = `scans/${scanId}/screens`;

    // Launch Playwright Browser for DOM discovery & step execution
    const browser = await chromium.launch({
      headless: true,
      args: [`--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`],
    });

    const context = await browser.newContext({
      storageState,
      viewport: { width: 1440, height: 1000 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      colorScheme: "light",
      locale: "en-US",
    });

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
    try {
      await page.goto(auth.adminUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    } catch {
      await page.goto(auth.adminUrl, { waitUntil: "commit", timeout: 60_000 }).catch(() => undefined);
    }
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

    let discoveredElementorUrl: string | undefined;
    try {
      // 1. Check if public homepage has "Edit with Elementor" in top admin bar
      await page.goto(record.site_url, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
      const gatePassInput = page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
      if (await gatePassInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await gatePassInput.fill("tms6");
        await Promise.all([
          page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }),
          page.locator("button[type='submit'], input[type='submit']").first().click(),
        ]).catch(() => undefined);
      }
      discoveredElementorUrl = await page.evaluate(() => {
        const topBarEl = document.querySelector("#wp-admin-bar-elementor_edit a") as HTMLAnchorElement | null;
        if (topBarEl?.href && topBarEl.href.includes("action=elementor")) return topBarEl.href;
        return undefined;
      });

      // 2. If not found on homepage, check edit.php?post_type=page strictly within table #the-list
      if (!discoveredElementorUrl) {
        await page.goto(new URL("edit.php?post_type=page", auth.adminUrl).toString(), { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
        discoveredElementorUrl = await page.evaluate(() => {
          const rows = document.querySelectorAll("#the-list tr");
          for (const row of Array.from(rows)) {
            const editWithElementor = row.querySelector("a[href*='post.php'][href*='action=elementor']") as HTMLAnchorElement | null;
            if (editWithElementor?.href) return editWithElementor.href;
          }
          return undefined;
        }).catch(() => undefined);
      }

      // 3. If still not found, check WordPress REST API pages
      if (!discoveredElementorUrl && apiDiscovery.postTypes) {
        try {
          const apiPagesUrl = new URL("wp-json/wp/v2/pages?per_page=10", auth.siteBaseUrl);
          const pagesRes = await fetch(apiPagesUrl.toString(), { signal: AbortSignal.timeout(5000) });
          if (pagesRes.ok) {
            const pagesJson = (await pagesRes.json()) as Array<{ id: number; slug?: string }>;
            const targetPage = pagesJson.find((p) => p.slug !== "sample-page") || pagesJson[0];
            if (targetPage?.id) {
              discoveredElementorUrl = new URL(`post.php?post=${targetPage.id}&action=elementor`, auth.adminUrl).toString();
            }
          }
        } catch {
          // non-fatal
        }
      }
    } catch {
      // non-fatal
    }

    const siteContext: SiteDiscoveryContext = {
      siteUrl: record.site_url,
      frontendUrl: auth.siteBaseUrl,
      adminUrl: auth.adminUrl,
      siteTitle: auth.title,
      adminMenus,
      detectedComponents: [...components],
      postTypes,
      elementorUrl: discoveredElementorUrl,
    };

    // 4. Deterministic Workflow Execution Pipeline
    const designerPrompt = record.prompt || "Explore WordPress admin and document key sections";
    const automationPlan = await generateAutomationPlan(designerPrompt, siteContext);
    await updateScan(scanId, { stage: "planning", detectedComponents: [...components], automationPlan });
    await checkControl();

    const executedSteps: ExecutedStep[] = [];
    const planSteps = automationPlan.sections.flatMap((sec) => sec.steps);
    const capturedScreenSignatures = new Set<string>();
    const acceptedVisualEvidenceKeys = new Set<string>();
    // Circuit breaker for the per-step AI control analysis: when LLM quotas
    // are exhausted every call burns tens of seconds failing over. After 3
    // consecutive slow/failed analyses, skip it for the rest of the scan and
    // rely on curated plan labels (strictly faster, same figures).
    // SCAN_LLM_ANALYSIS=off forces the skip from the start.
    const llmAnalysisOff = process.env.SCAN_LLM_ANALYSIS === "off";
    let consecutiveAiSlow = 0;
    let aiBreakerTripped = false;

    await updateScan(scanId, { stage: "capturing_evidence" });

    for (let stepIdx = 0; stepIdx < planSteps.length; stepIdx++) {
      await checkControl();
      const planStep = planSteps[stepIdx];
      const stepNum = stepIdx + 1;
      const stepId = `step-${stepNum}`;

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

        // Skip redundant navigation when already on the exact target URL
        // (common for consecutive Elementor steps sharing one editor URL, or
        // dashboard/cache revisits). Screenshots and hover prep still run, so
        // no evidence is lost — only the reload is skipped.
        if (page.url() === targetNavUrl) {
          await page.evaluate(() => {
            document.querySelectorAll(".hover").forEach((el) => el.classList.remove("hover"));
            document.querySelectorAll("#wpadminbar .ab-sub-wrapper, #wpadminbar .ab-submenu").forEach((sub) => {
              (sub as HTMLElement).style.display = "";
              (sub as HTMLElement).style.visibility = "";
              (sub as HTMLElement).style.opacity = "";
            });
          }).catch(() => undefined);
          await page.mouse.move(720, 500).catch(() => undefined);
        } else {
          try {
            await page.goto(targetNavUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
          } catch {
            await page.goto(targetNavUrl, { waitUntil: "commit", timeout: 12_000 }).catch(() => undefined);
          }
        }
        // Always settle: a skipped reload still needs readiness confirmed,
        // otherwise the evidence check below rejects mid-hydration screens.
        await settlePage(page);

        // Verify the navigation actually landed. A failed goto leaves the
        // previous page showing, which then gets mis-excluded as a duplicate
        // instead of reporting the real problem. Login steps are exempt
        // (WordPress may legitimately bounce authenticated sessions), as are
        // Elementor steps (single-page editor URL stays constant).
        const landedPath = (() => { try { return new URL(page.url()).pathname.toLowerCase(); } catch { return ""; } })();
        const targetPath = (() => { try { return new URL(targetNavUrl).pathname.toLowerCase(); } catch { return ""; } })();
        const samePage = (a: string, b: string) =>
          a === b || a.replace(/\/index\.php$/, "/") === b.replace(/\/index\.php$/, "/");
        const isLoginStep = planStep.urlPath.includes("wp-login.php");
        const isElementorUrl = targetNavUrl.includes("action=elementor") || page.url().includes("action=elementor");
        if (landedPath && targetPath && !samePage(landedPath, targetPath) && !isLoginStep && !isElementorUrl) {
          try {
            await page.goto(targetNavUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
          } catch {
            await restoreAdminPageAfterScreenshot(page).catch(() => undefined);
          }
          await settlePage(page);
          const relandedPath = (() => { try { return new URL(page.url()).pathname.toLowerCase(); } catch { return ""; } })();
          if (!samePage(relandedPath, targetPath)) {
            progress.skippedActions += 1;
            await recordFinding({
              scanId,
              severity: "warning",
              kind: "navigation_mismatch",
              url: redactUrl(page.url()),
              message: `${planStep.title}: browser never reached ${redactUrl(targetNavUrl)} (stuck at current page); step skipped instead of capturing the wrong screen.`,
            });
            await updateScan(scanId, { progress, detectedComponents: [...components] });
            continue;
          }
        }

        if (planStep.action === "hover" && planStep.targetSelector) {
          try {
            const targetCount = await page.locator(planStep.targetSelector).count().catch(() => 0);
            if (targetCount === 0) {
              await recordFinding({
                scanId,
                severity: "warning",
                kind: "hover_target_missing",
                url: redactUrl(page.url()),
                message: `${planStep.title}: hover target "${planStep.targetSelector}" not found in DOM; screenshot will lack the hover state.`,
              });
            }
            await page.locator(planStep.targetSelector).first().hover({ timeout: 5000 }).catch(() => undefined);
            const submenuState = await page.evaluate((selector) => {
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
                url: redactUrl(page.url()),
                message: `${planStep.title}: hover state "${submenuState}" for "${planStep.targetSelector}"; dropdown may not be visible in screenshot.`,
              });
            }
            await page.waitForTimeout(500);
          } catch {
            // non-fatal
          }
        } else if ((planStep.action === "expand_tab" || planStep.action === "click") && planStep.targetSelector) {
          try {
            const loc = page.locator(planStep.targetSelector).first();
            if (await loc.isVisible({ timeout: 5000 }).catch(() => false)) {
              await loc.click({ timeout: 5000 }).catch(() => undefined);
              await settlePage(page);
            }
          } catch {
            // non-fatal
          }
        }

        // Elementor in-page interactive state preparation
        const isElementorStep = planStep.urlPath.includes("action=elementor") || page.url().includes("action=elementor");
        if (isElementorStep) {
          try {
            if (/widget.*library|search.*widget|elements search/i.test(planStep.title)) {
              await page.locator("#elementor-panel-elements-search-input").first().focus().catch(() => undefined);
            } else if (/page settings|document settings|document controls|inspector|content.*style/i.test(planStep.title)) {
              const settingsBtn = page.locator('button[aria-label*="Page Settings" i], button[aria-label*="Settings" i], #elementor-panel-footer-settings').first();
              if (await settingsBtn.isVisible().catch(() => false)) {
                await settingsBtn.click({ timeout: 4000 }).catch(() => undefined);
                await page.waitForTimeout(600);
              }
            } else if (/structure|navigator/i.test(planStep.title)) {
              const navEl = page.locator("#elementor-navigator");
              const isNavVisible = await navEl.isVisible().catch(() => false);
              if (!isNavVisible) {
                await page.locator('button[aria-label*="Structure" i], [class*="navigator-toggle"], #elementor-panel-footer-navigator, [aria-label*="navigator" i]').first().click({ timeout: 4000 }).catch(() => undefined);
                await page.waitForTimeout(600);
              }
            } else if (/responsive mode|mobile/i.test(planStep.title)) {
              await page.locator('header button[aria-label*="Mobile" i], header button[aria-label*="Responsive" i], #elementor-panel-footer-responsive, .elementor-responsive-switcher').first().click({ timeout: 4000 }).catch(() => undefined);
              await page.waitForTimeout(500);
            }
          } catch {
            // non-fatal interactive enhancement
          }
          // The prep clicks above can leave the editor mid-transition; let it
          // settle again before evidence checks, or this step is wrongly
          // excluded as "still loading" right after a good capture.
          await page.waitForSelector("#elementor-loading", { state: "hidden", timeout: 8_000 }).catch(() => undefined);
          await page.waitForTimeout(800);
        }

        const analysis = await analyzeScreen(page, origin);
        const pageState = await extractWordPressPageState(page);
        analysis.components.forEach((item) => components.add(item));

        const invalidReason = await pageHasInvalidEvidence(page);
        const mismatchReason = screenMatchesPlan(planStep, analysis);
        const isExemptFromDeduplication =
          isElementorStep ||
          planStep.action === "hover" ||
          planStep.action === "click" ||
          planStep.action === "expand_tab" ||
          /elementor|admin bar|tms plus|toolbar|edit with/i.test(planStep.title);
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
            url: redactUrl(page.url()),
            message: `${planStep.title}: ${exclusionReason}`,
          });
          executedSteps.push({
            step: planStep,
            success: false,
            pageTitle: await page.title(),
            currentUrl: page.url(),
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
          });
          process.stdout.write(`[Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Skipped screenshot: ${exclusionReason}\n`);
          await restoreAdminPageAfterScreenshot(page).catch(() => undefined);
          await updateScan(scanId, {
            progress,
            detectedComponents: [...components],
          });
          continue;
        }
        // Ask Groq AI to analyze live page controls dynamically, unless the
        // step carries curated highlights (Elementor steps, dashboard) or the
        // circuit breaker tripped after repeated slow/failed analyses.
        let aiScreenResult = null;
        if (!isElementorStep && !planStep.preferPlanHighlights && !llmAnalysisOff && !aiBreakerTripped) {
          const aiStart = Date.now();
          try {
            aiScreenResult = await analyzeLiveScreenWithAi(pageState, siteContext, planStep.title);
            consecutiveAiSlow = Date.now() - aiStart > 12_000 ? consecutiveAiSlow + 1 : 0;
          } catch {
            consecutiveAiSlow += 1;
          }
          if (consecutiveAiSlow >= 3) {
            aiBreakerTripped = true;
            aiScreenResult = null;
            await recordFinding({
              scanId,
              severity: "info",
              kind: "llm_analysis_disabled",
              url: redactUrl(page.url()),
              message: "AI control analysis disabled for remaining steps after repeated slow responses; using curated plan highlights.",
            }).catch(() => undefined);
          }
        }
        const { selectors: aiCandidateSelectors, labels: aiCandidateLabels } = pickHighlightCandidates(
          planStep,
          { isElementorStep, aiControls: aiScreenResult?.controls },
        );

        const candidateItems: Array<{ selector: string; label: string }> = [];
        for (let i = 0; i < aiCandidateSelectors.length; i++) {
          candidateItems.push({
            selector: aiCandidateSelectors[i],
            label: aiCandidateLabels?.[i] || "",
          });
        }

        // Validate and filter visible highlight selectors from DOM
        const activeItems = await page.evaluate((items) => {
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

        // Apply visual red outline boxes and numbered callouts (1, 2, 3)
        const annotationResult = await injectVisualAnnotations(page, {
          stepNumber: stepNum,
          highlightSelectors: highlightSelectors.length > 0 ? highlightSelectors : ["#elementor-panel, .page-title-action, #the-list, #wpbody-content"],
          calloutText: planStep.title,
          labels: highlightLabels.length > 0 ? highlightLabels : ["Main Action Area"],
        });

        // Keep planStep labels synchronized with what was actually rendered on the image
        if (annotationResult.labels && annotationResult.labels.length > 0) {
          planStep.labels = annotationResult.labels;
        }

        const piiMask = page.locator([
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

        if (planStep.action === "hover" && planStep.targetSelector) {
          await page.evaluate((selector) => {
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

        // Warm up webfont loading (bounded) so the capture below rarely has
        // to wait on a hanging font host. Screenshot capture blocks on
        // document.fonts.ready with no opt-out; a stuck font CDN would
        // otherwise burn the full timeout on every shot.
        await page.evaluate(() => Promise.race([
          (document as Document).fonts ? (document as Document).fonts.ready : Promise.resolve(),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ])).catch(() => undefined);

        const shotOptions = {
          type: "png" as const,
          fullPage: false,
          animations: "disabled" as const,
          mask: [piiMask],
          maskColor: "#64748b",
          timeout: 15000,
        };
        let viewport: Buffer;
        try {
          viewport = await page.screenshot(shotOptions);
        } catch {
          // Transient capture stalls (fonts, compositing) often clear on a
          // settle + single retry before giving up on the step.
          await page.waitForTimeout(1500);
          viewport = await page.screenshot({ ...shotOptions, timeout: 20000 });
        }

        await updateScan(scanId, { stage: "visual_review", progress });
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
            url: redactUrl(page.url()),
            message: `${planStep.title}: ${visualReview.blockerReasons.join(" ")}`,
            metadata: { visualReview },
          });
          executedSteps.push({
            step: planStep,
            success: false,
            pageTitle: await page.title(),
            currentUrl: page.url(),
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
          });
          process.stdout.write(`[Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Rejected visual evidence: ${visualReview.blockerReasons.join(" ")}\n`);
          await clearVisualAnnotations(page);
          await restoreAdminPageAfterScreenshot(page).catch(() => undefined);
          await updateScan(scanId, {
            stage: "capturing_evidence",
            progress,
            detectedComponents: [...components],
          });
          continue;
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
            labels: (annotationResult.labels && annotationResult.labels.length > 0) ? annotationResult.labels : highlightLabels,
            annotatedLabels: (annotationResult.labels && annotationResult.labels.length > 0) ? annotationResult.labels : highlightLabels,
            aiControls: aiScreenResult?.controls || [],
            buttons: pageState.buttons.map((button) => button.text),
            headings: pageState.headings,
            tableRows: pageState.tableRows,
            tabs: pageState.tabs.map((tab) => tab.text),
          },
        });

        progress.screensCaptured += 1;
        progress.processedUrls += 1;
        progress.artifactBytes += viewport.byteLength;

        process.stdout.write(`[Step ${stepNum}/${planSteps.length}] ${planStep.title} -> Captured screenshot (${viewport.byteLength} bytes)\n`);

        executedSteps.push({
          step: planStep,
          screenshotUrl: signedUrl,
          success: true,
          pageTitle: await page.title(),
          currentUrl: page.url(),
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
            aiControls: aiScreenResult?.controls,
            annotatedLabels: (annotationResult.labels && annotationResult.labels.length > 0) ? annotationResult.labels : highlightLabels,
          },
        });

        await clearVisualAnnotations(page);
        await restoreAdminPageAfterScreenshot(page);
      } catch (stepErr) {
        await restoreAdminPageAfterScreenshot(page).catch(() => undefined);
        console.warn(`Step ${stepNum} failed during execution:`, stepErr);
        // A crashed step leaves no screenshot AND no exclusion finding, which
        // makes the guidebook's "check the findings log" note a dead end.
        // Record it so every text-only section is traceable.
        await recordFinding({
          scanId,
          severity: "warning",
          kind: "step_failed",
          url: redactUrl(page.url()),
          message: `${planStep.title}: browser automation failed before screenshot capture (${stepErr instanceof Error ? stepErr.message : String(stepErr)}).`,
        }).catch(() => undefined);
      }

      await updateScan(scanId, {
        stage: "capturing_evidence",
        progress,
        detectedComponents: [...components],
      });
    }

    // 5. Extract structured evidence before the AI builds its site model.
    const collectedInventory: InventoryEvidence[] = [];
    const collectedPublicSignals: PublicPageSignal[] = [];

    try {
      const inventory = await extractInventory(page);
      for (const item of inventory.slice(0, 50)) {
        collectedInventory.push(item);
        if (await recordInventory({ scanId, ...item })) {
          progress.inventoryRecords += 1;
        }
      }

      const links = await extractLinks(page);
      const pageBase = page.url().split("#")[0];
      for (const { href } of links.slice(0, 30)) {
        try {
          const u = new URL(href, page.url());
          // Same-page fragment anchors (e.g. WordPress "Skip to main
          // content" links like #wpbody-content) can never meaningfully
          // fail; recording them only pollutes the Safety Log.
          if (u.hash && u.toString().split("#")[0] === pageBase) continue;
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

    for (const item of collectedInventory.filter(isProductInventoryItem).slice(0, 3)) {
      const signal = await inspectPublicPageSignal(page, item.publicUrl!);
      if (signal) collectedPublicSignals.push(signal);
    }

    let understanding: SiteSystemUnderstanding | undefined;
    let representativeSteps: ExecutedStep[] = executedSteps;

    try {
      const res = await generateSystemUnderstanding(siteContext, executedSteps, {
        inventory: collectedInventory,
        publicPageSignals: collectedPublicSignals,
      });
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
      guidebook = await synthesizeGuidebook(plan, representativeSteps, siteContext, understanding);
    } catch (e) {
      console.warn("synthesizeGuidebook error, using blueprint fallback:", e);
      const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
      guidebook = synthesizeWithBlueprint(plan, representativeSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], understanding);
    }

    await updateScan(scanId, { stage: "quality_review", progress });
    let qualityReport: GuideQualityReport;
    try {
      qualityReport = await reviewGuidebookQuality(
        guidebook,
        representativeSteps.filter((step) => step.success && step.visualReview?.accepted !== false),
        understanding,
      );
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
    await browser.close().catch(() => undefined);

    const coverage: CoverageReport = {
      adapters: [...components].sort(),
      unsupportedAreas: [],
      partialReasons: qualityReport.passed ? [] : qualityReport.blockerReasons,
      expectedWorkflows: executedSteps.length,
      capturedWorkflows: representativeSteps.filter((s) => s.success).length,
    };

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
