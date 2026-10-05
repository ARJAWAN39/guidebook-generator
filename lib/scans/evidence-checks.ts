import type { Page } from "playwright";
import type { ScreenAnalysis } from "./extract";

export function expectedPostType(urlPath: string): string | undefined {
  try {
    const parsed = new URL(urlPath, "https://example.test/wp-admin/");
    if (parsed.pathname.endsWith("/edit.php") && !parsed.searchParams.has("post_type")) return "post";
    if (parsed.pathname.endsWith("/post-new.php") && !parsed.searchParams.has("post_type")) return "post";
    return parsed.searchParams.get("post_type") || undefined;
  } catch {
    return undefined;
  }
}

export function actualPostType(analysis: ScreenAnalysis): string | undefined {
  try {
    const parsed = new URL(analysis.url);
    if (parsed.pathname.endsWith("/edit.php") && !parsed.searchParams.has("post_type")) return "post";
    if (parsed.pathname.endsWith("/post-new.php") && !parsed.searchParams.has("post_type")) return "post";
    return parsed.searchParams.get("post_type") || (typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined);
  } catch {
    return typeof analysis.metadata.customPostType === "string" ? analysis.metadata.customPostType : undefined;
  }
}

export async function pageHasInvalidEvidence(page: Page): Promise<string | undefined> {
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

export function screenMatchesPlan(planStep: { title: string; urlPath: string }, analysis: ScreenAnalysis): string | undefined {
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
