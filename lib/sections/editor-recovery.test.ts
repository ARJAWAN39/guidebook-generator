import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { classifyEditorState, dismissBlockingModals, isDismissButtonText, type EditorSignals } from "./editor-recovery";

function signals(overrides: Partial<EditorSignals> = {}): EditorSignals {
  return {
    href: "https://example.test/wp-admin/post.php?post=24&action=elementor",
    bodyText: "Elementor canvas",
    loaderVisible: false,
    canvasReady: true,
    hasChrome: true,
    ...overrides,
  };
}

describe("editor state detection", () => {
  it("reports a booted editor as ready", () => {
    expect(classifyEditorState(signals())).toBe("ready");
  });

  it("reports Elementor's Safe Mode screen when the post lock is held", () => {
    const state = classifyEditorState(
      signals({
        bodyText: "Can't Edit? Elementor failed to load. Try Safe Mode to recover.",
        canvasReady: false,
      }),
    );
    expect(state).toBe("safe-mode");
  });

  it("reports a page that is not the editor as absent", () => {
    expect(classifyEditorState(signals({ href: "https://example.test/wp-admin/index.php" }))).toBe("absent");
  });

  it("reports a booting editor as loading", () => {
    expect(classifyEditorState(signals({ canvasReady: false, loaderVisible: true }))).toBe("loading");
    expect(classifyEditorState(signals({ canvasReady: false, loaderVisible: false, hasChrome: true }))).toBe("loading");
  });
});

describe("onboarding tour dismissal", () => {
  it("recognizes guided tour skip labels without matching normal actions", () => {
    expect(isDismissButtonText("Skip tour")).toBe(true);
    expect(isDismissButtonText("End tour")).toBe(true);
    expect(isDismissButtonText("Maybe later")).toBe(true);
    expect(isDismissButtonText("Next")).toBe(false);
    expect(isDismissButtonText("Save Draft")).toBe(false);
  });

  it("clicks Skip tour and hides floating Site Kit / onboarding tour popovers", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.setContent(`
        <div id="wpwrap">
          <div id="adminmenu" style="width:160px;height:600px;">Sidebar</div>
          <div id="custom-tour-card" style="position:fixed;top:80px;left:200px;width:320px;height:180px;background:#fff;">
            <div>STEP 1 OF 3</div>
            <h3>Welcome, Ann!</h3>
            <p>First, open Site Kit here.</p>
            <button id="skip-btn" type="button" onclick="window.__skipped = true">Skip tour</button>
            <button type="button">Next</button>
          </div>
        </div>
      `);
      const dismissed = await dismissBlockingModals(page, "test-tour");
      expect(dismissed).toBe(true);
      const state = await page.evaluate(() => ({
        skipped: Boolean((window as unknown as { __skipped?: boolean }).__skipped),
        display: window.getComputedStyle(document.getElementById("custom-tour-card")!).display,
        sidebarVisible: window.getComputedStyle(document.getElementById("adminmenu")!).display !== "none",
      }));
      expect(state.skipped).toBe(true);
      expect(state.display).toBe("none");
      expect(state.sidebarVisible).toBe(true);
    } finally {
      await browser.close();
    }
  }, 30_000);
});
