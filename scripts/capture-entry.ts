/**
 * Focused single-step evidence capture: "frontend → Edit with Elementor".
 *
 * Captures ONE annotated screenshot showing how to reach the Elementor visual
 * builder through the live website, without running a full scan (no queue, no
 * database). Reuses the worker's own machinery (auth, browser guards, hover
 * state preparation, visual annotator) so the result is directly
 * representative of guidebook Section 6.2 evidence.
 *
 * Usage:
 *   SITE_URL=https://example.test WP_USER=temp-admin WP_PASS=secret \
 *     npx tsx scripts/capture-entry.ts [--step=elementor|visitsite] [--page=/about-us] [--out=/tmp/entry.png]
 *
 * Env:
 *   SITE_URL   HTTPS URL of the WordPress site (required)
 *   WP_USER    Temporary admin/editor username (required)
 *   WP_PASS    Temporary password (required, never logged)
 *   GATE_PASS  Optional password-gate value if the site shows one (e.g. staging gate)
 *
 * Exit codes: 0 screenshot written and target annotated; 2 screenshot written
 * but the target was missing/hidden (see JSON report); 1 usage/auth failure.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "playwright";
import { authenticateWordPress } from "../lib/scans/authenticate";
import { browserHeadless } from "../lib/scans/config";
import { installBrowserGuards } from "../lib/scans/browser-guards";
import {
  chromiumHostResolverRule,
  normalizeSiteUrl,
  resolvePublicHttpUrl,
} from "../lib/scans/security";
import { injectVisualAnnotations } from "../lib/scans/visual-annotator";

type EntryStep = "elementor" | "visitsite";

const STEP_CONFIG: Record<
  EntryStep,
  { targetSelector: string; highlightSelectors: string[]; labels: string[]; callout: string }
> = {
  elementor: {
    targetSelector: "[id^=\"wp-admin-bar-elementor_edit\"]",
    highlightSelectors: ["[id^=\"wp-admin-bar-elementor_edit\"]", "#wp-admin-bar-elementor_edit", "#wpadminbar"],
    labels: ["Edit with Elementor"],
    callout: "Live Public Website — Edit with Elementor Action Shortcut",
  },
  visitsite: {
    targetSelector: "#wp-admin-bar-site-name",
    highlightSelectors: ["#wp-admin-bar-site-name", "#wp-admin-bar-view-site", "#wpadminbar"],
    labels: ["Site Name", "Visit Site Shortcut"],
    callout: "WordPress Admin Bar — Site Name & Visit Site Shortcut",
  },
};

function argValue(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  return fallback;
}

function usageError(message: string): never {
  process.stderr.write(`Error: ${message}\n\n`);
  process.stderr.write(
    "Usage: SITE_URL=https://example.test WP_USER=u WP_PASS=p npx tsx scripts/capture-entry.ts [--step=elementor|visitsite] [--page=/about-us] [--out=/tmp/entry.png]\n",
  );
  process.exit(1);
}

async function run(): Promise<void> {
  const siteUrl = process.env.SITE_URL;
  const username = process.env.WP_USER;
  const password = process.env.WP_PASS;
  if (!siteUrl) usageError("SITE_URL is required.");
  if (!username || !password) usageError("WP_USER and WP_PASS are required.");

  const stepName = (argValue("step", "elementor") || "elementor").toLowerCase();
  if (stepName !== "elementor" && stepName !== "visitsite") {
    usageError(`--step must be "elementor" or "visitsite", got "${stepName}".`);
  }
  const step: EntryStep = stepName;
  const config = STEP_CONFIG[step];
  const pagePath = argValue("page", "/") || "/";
  const outPath = resolve(argValue("out", `/tmp/capture-entry-${step}.png`) || `/tmp/capture-entry-${step}.png`);

  const resolvedTarget = await resolvePublicHttpUrl(normalizeSiteUrl(siteUrl as string));
  const target = resolvedTarget.url;
  const pinnedAddress = resolvedTarget.addresses[0];

  const auth = await authenticateWordPress(target, { username: username as string, password: password as string }, pinnedAddress);

  const browser = await chromium.launch({
    headless: browserHeadless(),
    args: [`--host-resolver-rules=${chromiumHostResolverRule(target.hostname, pinnedAddress)}`],
  });
  try {
    const context = await browser.newContext({
      storageState: auth.storageState,
      viewport: { width: 1440, height: 1000 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      colorScheme: "light",
      locale: "en-US",
    });
    // Read-only: login already happened; block any further state-changing posts.
    await installBrowserGuards(context, {
      allowLoginPost: false,
      onBlocked: ({ method, url, reason }) => {
        process.stderr.write(`[blocked] ${method} ${url} :: ${reason}\n`);
      },
    });

    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    page.setDefaultNavigationTimeout(25_000);

    const pageUrl = new URL(pagePath, auth.siteBaseUrl).toString();
    await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => undefined);
    await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(600);

    // Optional staging password gate (same handling as the scan worker discovery).
    const gateInput = page.locator("input[name='hwsp_motech'], input[name='password_protected_pwd']").first();
    if (await gateInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      if (!process.env.GATE_PASS) {
        throw new Error("Site shows a password gate and GATE_PASS is not set.");
      }
      await gateInput.fill(process.env.GATE_PASS);
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }),
        page.locator("button[type='submit'], input[type='submit']").first().click(),
      ]).catch(() => undefined);
      await page.waitForTimeout(600);
    }

    const adminBarCount = await page.locator("#wpadminbar").count().catch(() => 0);
    const targetCount = await page.locator(config.targetSelector).count().catch(() => 0);
    process.stderr.write(`[capture] adminBar=${adminBarCount} target=${targetCount} url=${page.url()}\n`);
    // Diagnostic: which admin-bar items actually exist (helps when the target moved).
    let adminBarIds: string[] = [];
    try {
      adminBarIds = await page.evaluate(() =>
        [...document.querySelectorAll("#wpadminbar li")].map((li) => li.id || "?").slice(0, 40),
      );
    } catch (err) {
      process.stderr.write(`[capture] adminBarIds evaluate failed: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}\n`);
    }

    let targetState = "target-missing";
    if (targetCount > 0) {
      process.stderr.write(`[capture] hovering ${config.targetSelector}\n`);
      await page.locator(config.targetSelector).first().hover({ timeout: 5000 }).catch(() => undefined);
      targetState = await page
        .evaluate((selector) => {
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
        }, config.targetSelector)
        .catch(() => "evaluation-failed");
      await page.waitForTimeout(500);
      process.stderr.write(`[capture] targetState=${targetState}\n`);
    }

    // Keep only selectors that resolve to a visible element (mirrors run-scan).
    const visibleSelectors = await page
      .evaluate((selectors: string[]) => {
        const out: string[] = [];
        for (const selector of selectors) {
          try {
            const match = [...document.querySelectorAll(selector)].find((el) => {
              const r = el.getBoundingClientRect();
              const s = window.getComputedStyle(el);
              return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
            });
            if (match) out.push(selector);
          } catch {
            // Ignore invalid selector.
          }
        }
        return out;
      }, config.highlightSelectors)
      .catch(() => [] as string[]);

    const annotation = await injectVisualAnnotations(page, {
      stepNumber: 1,
      highlightSelectors: visibleSelectors.length > 0 ? visibleSelectors : ["#wpadminbar"],
      calloutText: config.callout,
      labels: config.labels,
    });
    process.stderr.write(`[capture] annotated=${annotation.count}\n`);

    const png = await page.screenshot({ type: "png", fullPage: false, animations: "disabled" });
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, png);

    const report = {
      out: outPath,
      bytes: png.byteLength,
      pageUrl: page.url(),
      pageTitle: await page.title().catch(() => ""),
      adminBarPresent: adminBarCount > 0,
      targetSelector: config.targetSelector,
      targetFound: targetCount > 0,
      targetState,
      visibleSelectors,
      annotatedCount: annotation.count,
      annotatedLabels: annotation.labels,
      adminBarIds,
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

    await context.close().catch(() => undefined);
    if (targetCount === 0 || annotation.count === 0) process.exit(2);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

run().catch((err) => {
  process.stderr.write(`Capture failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
