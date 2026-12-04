import { createHash, randomUUID } from "node:crypto";
import { chromium, type Locator } from "playwright";
import { authenticateWordPress } from "./authenticate";
import { installBrowserGuards } from "./browser-guards";
import {
  deleteScanScreensByTitle,
  getScanSnapshot,
  getScanWorkerRecord,
  isCancellationRequested,
  recordFinding,
  recordScreen,
} from "./db";
import { getCredentials, putArtifact } from "./object-store";
import { screenshotApiUrl } from "./guidebook-urls";
import {
  assertPublicHttpUrl,
  chromiumHostResolverRule,
  normalizeSiteUrl,
  redactUrl,
  resolvePublicHttpUrl,
} from "./security";
import { pauseEditorVideos, settlePage, waitForEvidenceReady } from "./settle";
import { pageHasInvalidEvidence, screenMatchesPlan } from "./evidence-checks";
import { classifyStep } from "./step-dispatch";
import { analyzeScreen } from "./extract";
import type { ScreenAnalysis } from "./extract";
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
import {
  annotateEl1Step,
  captureEl1Screenshot,
  prepareEl1Step,
  restoreEl1Step,
} from "../sections/section-3-elementor-1";
import {
  clearVisualAnnotations,
  injectVisualAnnotations,
} from "./visual-annotator";
import { waitForIconFonts } from "../sections/page-ready";
import { dismissBlockingModals } from "../sections/editor-recovery";
import { extractWordPressPageState, type PageInteractiveState } from "../ai/browser-agent";
import { reviewEvidenceScreenshot } from "../ai/visual-review";
import { syncRuntimeAiEnv } from "../ai/provider";
import type { PlanStep } from "../ai/planner";

export interface RecaptureResult {
  ok: boolean;
  screenshotUrl?: string;
  reason?: string;
}

async function discoverEditorUrl(
  context: import("playwright").BrowserContext,
  authAdminUrl: string,
  siteUrl: string,
): Promise<string | undefined> {
  const probeRest: Promise<string | undefined> = (async () => {
    try {
      const siteBase = new URL(authAdminUrl).origin;
      const pagesRes = await fetch(new URL("wp-json/wp/v2/pages?per_page=10", siteBase).toString(), {
        signal: AbortSignal.timeout(5000),
      });
      if (!pagesRes.ok) return undefined;
      const pagesJson = (await pagesRes.json()) as Array<{ id: number; slug?: string }>;
      const target = pagesJson.find((p) => p.slug !== "sample-page" && p.slug !== "privacy-policy") || pagesJson[0];
      if (target?.id) return new URL(`post.php?post=${target.id}&action=elementor`, authAdminUrl).toString();
    } catch {
      // non-fatal
    }
    return undefined;
  })();
  const editPage = await context.newPage().catch(() => null);
  const homePage = await context.newPage().catch(() => null);
  try {
    const probeEdit: Promise<string | undefined> = (async () => {
      if (!editPage) return undefined;
      await editPage
        .goto(new URL("edit.php?post_type=page", authAdminUrl).toString(), { waitUntil: "commit", timeout: 15_000 })
        .catch(() => null);
      await editPage.waitForSelector("#the-list tr", { state: "attached", timeout: 8_000 }).catch(() => undefined);
      return editPage
        .evaluate(() => {
          const rows = document.querySelectorAll("#the-list tr");
          for (const row of Array.from(rows)) {
            const link = row.querySelector("a[href*='post.php'][href*='action=elementor']") as HTMLAnchorElement | null;
            if (link?.href) return link.href;
          }
          return undefined;
        })
        .catch(() => undefined);
    })();
    const probeHome: Promise<string | undefined> = (async () => {
      if (!homePage) return undefined;
      await homePage.goto(siteUrl, { waitUntil: "commit", timeout: 15_000 }).catch(() => null);
      await homePage.waitForSelector("#wpadminbar", { state: "attached", timeout: 8_000 }).catch(() => undefined);
      return homePage
        .evaluate(() => {
          const topBarEl = document.querySelector("#wp-admin-bar-elementor_edit a") as HTMLAnchorElement | null;
          if (topBarEl?.href && topBarEl.href.includes("action=elementor")) return topBarEl.href;
          return undefined;
        })
        .catch(() => undefined);
    })();
    const [restUrl, editUrl, homeUrl] = await Promise.all([probeRest, probeEdit, probeHome]);
    return restUrl || editUrl || homeUrl;
  } finally {
    await editPage?.close().catch(() => undefined);
    await homePage?.close().catch(() => undefined);
  }
}

/**
 * Single-step recapture: re-runs ONE plan step (navigate → annotate →
 * capture → review) and replaces its screenshot, for the "Re-generate this
 * figure" flow. Same section-owned annotators as full scans (shared
 * dispatch) — no duplicated logic. Generic (non-section) steps use plan
 * selectors directly without the AI screen-analysis pass.
 */
export async function runRecaptureStep(scanId: string, stepId: string): Promise<RecaptureResult> {
  await syncRuntimeAiEnv().catch(() => undefined);
  const fail = async (reason: string): Promise<RecaptureResult> => {
    await recordFinding({
      scanId,
      severity: "warning",
      kind: "recapture_failed",
      message: `Recapture of step "${stepId}" failed: ${reason}`,
    }).catch(() => undefined);
    return { ok: false, reason };
  };

  const record = await getScanWorkerRecord(scanId);
  if (!record) return fail("scan does not exist");
  if (await isCancellationRequested(scanId).catch(() => false)) return fail("scan cancelled");

  const snapshot = await getScanSnapshot(scanId).catch(() => undefined);
  const planSteps = snapshot?.plan?.sections.flatMap((sec) => sec.steps) || [];
  const planStep: PlanStep | undefined =
    planSteps.find((s) => s.id === stepId) ||
    planSteps.find((s) => s.title.toLowerCase() === stepId.toLowerCase());
  if (!planStep) return fail("step not found in scan plan");

  const credentials = await getCredentials(record.secret_ref).catch(() => null);
  if (!credentials) return fail("missing credentials");
  const resolvedTarget = await resolvePublicHttpUrl(normalizeSiteUrl(record.site_url)).catch(() => null);
  if (!resolvedTarget) return fail("unresolvable site url");
  const target = resolvedTarget.url;
  const pinnedAddress = resolvedTarget.addresses[0];

  const auth = await authenticateWordPress(target, credentials, pinnedAddress).catch(() => null);
  if (!auth) return fail("authentication failed");

  const browser = await chromium
    .launch({
      headless: false,
      args: [
        `--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`,
        "--disable-blink-features=AutomationControlled",
        "--disable-dev-shm-usage",
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-save-password-bubble",
      ],
      ignoreDefaultArgs: ["--enable-automation"],
    })
    .catch(() => null);
  if (!browser) return fail("browser launch failed");

  try {
    const rawState = auth.storageState as {
      cookies?: Array<{ name: string; value: string; domain?: string; path?: string }>;
    };
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      colorScheme: "light",
      locale: "en-US",
    });
    const jar = (rawState.cookies || [])
      .filter((c) => c.name && typeof c.value === "string")
      .map((c) => ({ name: c.name, value: c.value, ...(c.domain ? { domain: c.domain } : {}), ...(c.path ? { path: c.path } : {}) }));
    if (jar.length > 0) await context.addCookies(jar).catch(() => undefined);

    await installBrowserGuards(context, { allowLoginPost: false });
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    page.setDefaultNavigationTimeout(25_000);
    const origin = new URL(auth.siteBaseUrl).origin;

    const isEditorStep = planStep.urlPath.includes("action=elementor");
    const discoveredElementorUrl = isEditorStep
      ? await discoverEditorUrl(context, auth.adminUrl, record.site_url).catch(() => undefined)
      : undefined;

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
    try {
      await assertPublicHttpUrl(targetNavUrl);
    } catch {
      await browser.close().catch(() => undefined);
      return fail("unsafe navigation target");
    }

    try {
      // Arrival steps need the hero video allowed BEFORE navigation (same
      // race as full scans: a request fired before the annotate-time route
      // exists dies in the media guard with no retry).
      if (isArrivalElementor(planStep)) await allowHeroVideo(page);
      await page.goto(targetNavUrl, { waitUntil: "commit", timeout: 12_000 });
    } catch {
      await page.goto(targetNavUrl, { waitUntil: "commit", timeout: 12_000 }).catch(() => undefined);
    }
    await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);
    await settlePage(page);
    await waitForEvidenceReady(page);
    if (isEditorStep) await pauseEditorVideos(page);

    if (planStep.action === "hover" && planStep.targetSelector) {
      try {
        const targetCount = await page.locator(planStep.targetSelector).count().catch(() => 0);
        if (targetCount > 0) {
          await page.locator(planStep.targetSelector).first().hover({ timeout: 5000 }).catch(() => undefined);
          await page.waitForTimeout(500).catch(() => undefined);
        }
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

    let analysis: ScreenAnalysis;
    let pageState: PageInteractiveState;
    try {
      analysis = await analyzeScreen(page, origin);
      pageState = await extractWordPressPageState(page);
    } catch {
      await settlePage(page);
      analysis = await analyzeScreen(page, origin);
      pageState = await extractWordPressPageState(page);
    }

    const invalidReason = await pageHasInvalidEvidence(page);
    if (invalidReason) {
      await browser.close().catch(() => undefined);
      return fail(`invalid evidence: ${invalidReason}`);
    }
    const mismatchReason = screenMatchesPlan(planStep, analysis);
    if (mismatchReason) {
      await browser.close().catch(() => undefined);
      return fail(`screen mismatch: ${mismatchReason}`);
    }

    const c = classifyStep(planStep);
    if (isEditorStep && planStep.id !== "el7-duplicate-section") {
      await dismissBlockingModals(page).catch(() => undefined);
    }
    if (planStep.id.startsWith("el1-")) {
      await prepareEl1Step(page, planStep.id.replace("el1-", ""));
    }
    if (c.task) {
      await c.task.owner.prepare(page, c.task.key, planStep);
    }
    if (isEditorStep && planStep.id !== "el7-duplicate-section") {
      await dismissBlockingModals(page).catch(() => undefined);
    }

    let annotationResult: { count: number; labels: string[]; updatedInstruction?: string };
    try {
      annotationResult = c.isEntryMethodAOwned
        ? await annotateEntryMethodA(page)
        : c.isArrivalElementorOwned
            ? await annotateArrivalElementor(page)
            : c.isEntryMethodBOwned
              ? await annotateEntryMethodB(page)
              : c.isEl1Owned
                ? await annotateEl1Step(page, planStep.id.replace("el1-", ""))
                : c.task
                  ? await c.task.owner.annotate(page, c.task.key, planStep)
                  : await injectVisualAnnotations(page, {
                      stepNumber: planStep.stepNumber,
                      highlightSelectors:
                        planStep.highlightSelectors.length > 0
                          ? planStep.highlightSelectors
                          : ["#elementor-panel, .page-title-action, #the-list, #wpbody-content"],
                      calloutText: planStep.title,
                      labels: (planStep.labels || []).length > 0 ? planStep.labels as string[] : ["Main Action Area"],
                    });
    } catch {
      await clearVisualAnnotations(page).catch(() => undefined);
      annotationResult = { count: 0, labels: [] };
    }
    if (annotationResult.count === 0) {
      await browser.close().catch(() => undefined);
      return fail("annotator drew zero boxes");
    }
    if (annotationResult.labels.length > 0) planStep.labels = annotationResult.labels;
    if (annotationResult.updatedInstruction) planStep.instruction = annotationResult.updatedInstruction;

    if (planStep.urlPath.includes("action=elementor") || page.url().includes("action=elementor")) {
      await pauseEditorVideos(page);
      await page.waitForTimeout(2500).catch(() => undefined);
    }

    await waitForIconFonts(page);

    const piiMask = page.locator(
      [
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
      ].join(","),
    );

    const captureWithDrain = async (fn: () => Promise<Buffer | null>): Promise<Buffer | null> => {
      try {
        const first = await fn();
        if (first) return first;
      } catch {
        // fall through to drain + retry
      }
      await page.waitForTimeout(5000).catch(() => undefined);
      try {
        return await fn();
      } catch {
        return null;
      }
    };
    const shot = (opts: { mask?: Locator[] } = {}) =>
      page
        .screenshot({
          type: "png",
          fullPage: false,
          animations: "disabled",
          ...(opts.mask && opts.mask.length > 0 ? { mask: opts.mask, maskColor: "#64748b" as const } : {}),
          timeout: 12000,
        })
        .catch(() => null);

    let viewport: Buffer | null = null;
    if (c.isEntryMethodAOwned) {
      viewport = await captureWithDrain(() => captureEntryMethodAScreenshot(page, [piiMask]));
    } else if (c.isArrivalElementorOwned) {
      viewport = await captureWithDrain(() => captureArrivalElementorScreenshot(page, [piiMask]));
    } else if (c.isEntryMethodBOwned) {
      viewport = await captureWithDrain(() => captureEntryMethodBScreenshot(page, [piiMask]));
    } else if (c.isEl1Owned) {
      viewport = await captureWithDrain(() => captureEl1Screenshot(page, [piiMask]));
      await restoreEl1Step(page, planStep.id.replace("el1-", "")).catch(() => undefined);
    } else if (c.task) {
      viewport = await captureWithDrain(() => c.task!.owner.capture(page, [piiMask]));
      await c.task.owner.restore(page, c.task.key).catch(() => undefined);
    } else {
      viewport = await captureWithDrain(() => shot({ mask: [piiMask] }));
    }
    if (!viewport) {
      await browser.close().catch(() => undefined);
      return fail("screenshot capture timed out");
    }

    const visualReview = await reviewEvidenceScreenshot({
      planStep,
      analysis,
      pageState,
      screenshot: viewport,
      seenVisualKeys: new Set<string>(),
    }).catch(() => null);
    if (!visualReview || !visualReview.accepted) {
      await browser.close().catch(() => undefined);
      return fail(`visual review rejected: ${visualReview?.blockerReasons.join(" ") || "review error"}`);
    }

    const signature = createHash("sha256")
      .update(`recapture:${planStep.id}:${Date.now()}`)
      .digest("hex")
      .slice(0, 16);
    const viewportKey = `scans/${scanId}/screens/recapture-${planStep.id}.png`;
    await putArtifact(viewportKey, viewport, "image/png");
    const screenshotUrl = screenshotApiUrl(scanId, viewportKey);
    await deleteScanScreensByTitle(scanId, planStep.title).catch(() => undefined);
    await recordScreen({
      id: randomUUID(),
      scanId,
      ...analysis,
      signature,
      title: planStep.title,
      screenshotKey: viewportKey,
      metadata: {
        ...analysis.metadata,
        visualReview,
        labels: annotationResult.labels,
        annotatedLabels: annotationResult.labels,
        buttons: pageState.buttons.map((button) => button.text),
        headings: pageState.headings,
        tableRows: pageState.tableRows,
        tabs: pageState.tabs.map((tab) => tab.text),
      },
    });
    await clearVisualAnnotations(page).catch(() => undefined);
    await browser.close().catch(() => undefined);
    await recordFinding({
      scanId,
      severity: "info",
      kind: "recapture_completed",
      url: redactUrl(page.url()),
      message: `${planStep.title}: figure recaptured.`,
      metadata: { stepId: planStep.id },
    }).catch(() => undefined);
    return { ok: true, screenshotUrl };
  } catch (error) {
    try {
      await recordFinding({
        scanId,
        severity: "warning",
        kind: "recapture_failed",
        message: `Recapture of step "${stepId}" threw: ${error instanceof Error ? error.message : String(error)}`,
      }).catch(() => undefined);
    } catch {
      // ignore
    }
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function matchRecaptureStep(
  steps: Array<{ id: string; title: string }>,
  stepId: string,
): { id: string; title: string } | null {
  return (
    steps.find((s) => s.id === stepId) ||
    steps.find((s) => s.title.toLowerCase() === stepId.toLowerCase()) ||
    null
  );
}
