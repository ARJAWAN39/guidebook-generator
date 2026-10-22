import { describe, expect, it } from "vitest";
import { classifyEditorState, type EditorSignals } from "./editor-recovery";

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
