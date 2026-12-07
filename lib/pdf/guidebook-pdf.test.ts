import { describe, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { buildGuidebookHtml, cleanInstructionMarkdown, generateGuidebookPdf, screenshotKeyFromUrl } from "./guidebook-pdf";
import type { ScanSnapshot } from "@/lib/scans/types";

const snapshot: ScanSnapshot = {
  id: "pdf-test",
  siteUrl: "https://example.test/wp-admin",
  title: "Example Site",
  status: "completed",
  stage: "complete",
  progress: { discoveredUrls: 1, processedUrls: 1, screensCaptured: 0, linksChecked: 0, linksFailed: 0, inventoryRecords: 0, skippedActions: 0, artifactBytes: 0 },
  limits: { maxUrls: 10, maxDurationMinutes: 5, maxArtifactBytes: 50_000_000 },
  detectedComponents: [],
  coverage: { adapters: [], unsupportedAreas: [], partialReasons: [], expectedWorkflows: 2, capturedWorkflows: 2 },
  cancelRequested: false,
  createdAt: "2026-11-01T00:00:00.000Z",
  completedAt: "2026-11-01T00:01:00.000Z",
  expiresAt: "2026-11-08T00:00:00.000Z",
  guidebook: {
    title: "Example guidebook",
    summary: "Example guidebook",
    markdown: "# Duplicate title\n\n## Table of Contents\n\nOld contents\n\n## 1. First chapter\n\nA short instruction.\n\n## 2. Second chapter\n\n<script>alert('no')</script>More guidance.",
    stepsCount: 2,
    readTimeMinutes: 1,
    archetype: "wordpress",
    sections: [],
  },
  screens: [],
  linkSummary: { total: 0, passed: 0, failed: 0, skipped: 0 },
  recentLinks: [],
};

describe("guidebook PDF", () => {
  it("normalizes duplicated API screenshot paths to the canonical storage key", () => {
    const scanId = "c303667b-8027-4990-be61-fa70cac07f37";
    expect(screenshotKeyFromUrl(`/api/scans/${scanId}/screens/scans/${scanId}/screens/step-3.png`)).toBe(
      `scans/${scanId}/screens/step-3.png`,
    );
    expect(screenshotKeyFromUrl(`scans/${scanId}/screens/step-3.png`)).toBe(`scans/${scanId}/screens/step-3.png`);
  });

  it("builds one linked TOC and removes generated front matter and raw HTML", async () => {
    const html = await buildGuidebookHtml(snapshot);
    expect(html).toContain('href="#chapter-1"');
    expect(html).toContain("target-counter(attr(href), page)");
    expect(html).not.toContain("Duplicate title");
    expect(html).not.toContain("Old contents");
    expect(html).not.toContain("<script>alert");
  });

  it("removes capture labels and groups subsections into visual task units", async () => {
    const visualSnapshot = {
      ...snapshot,
      guidebook: {
        ...snapshot.guidebook!,
        markdown: "## 1. Pages\n\nManage the permanent pages.\n\n### 1.1 Add a page\n\n1. Click **Add Page** [Add Page].\n2. Enter a title.\n\n> Check the title before publishing.",
      },
    };
    const html = await buildGuidebookHtml(visualSnapshot);
    expect(cleanInstructionMarkdown("Click **Add Page** [Add Page].")).toBe("Click **Add Page**.");
    expect(html).toContain('class="instruction-task"');
    expect(html).toContain('class="instruction-body"');
    expect(html).toContain('class="chapter-intro chapter-intro--first"');
    expect(html).toContain('class="chapter-heading chapter-heading--numbered"');
    expect(html).toContain('<span class="chapter-number">1</span><span class="chapter-title"><span class="outline-space">&nbsp;</span>');
    expect(html).toContain('class="task-heading task-heading--numbered"');
    expect(html).toContain('<span class="task-code">1.1</span><span class="task-title"><span class="outline-space">&nbsp;</span>');
    expect(html).toContain('<span class="action-index">1</span>');
    expect(html).toContain('<span class="action-index">2</span>');
    expect(html).not.toContain("[Add Page]");
    expect(html).toContain('content: "Important"');
    expect(html).toContain(".instruction-task--visual { break-inside: avoid;");
    expect(html).toContain(".content figure img, .content img");
    expect(html).toContain(".instruction-task--editorial");
    expect(html).not.toContain('content: "Overview"');
    expect(html).toContain("max-height: 106mm");
    expect(html).toContain("min-width: 8.5mm");
    expect(html).toContain(".content figure { display: grid; justify-items: center; break-inside: avoid-page; page-break-inside: avoid; width: 100%; margin: 2mm 0 0.5mm; padding: 0; border: 0 !important;");
    expect(html).toContain(".content .figure-frame {");
    expect(html).toContain('font-family: "Jost"');
    expect(html).toContain(".content code { font-family:");
    expect(html).toContain(".chapter-lead { break-inside: avoid;");
    expect(html).not.toContain('class="cover"');
    expect(html).toContain('class="front-top"');
    expect(html).toContain("https://t.me/ShinjiruHosting");
    expect(html).toContain(">-End-<");
    expect(html).toContain("WordPress<span class=\"outline-space\">&nbsp;</span><br>Website Manual");
  });

  it("normalizes editorial headings and keeps their copy flush-left", async () => {
    const editorialSnapshot = {
      ...snapshot,
      guidebook: {
        ...snapshot.guidebook!,
        markdown: [
          "## 1. Getting Started, Access & Safety",
          "",
          "### About This Handbook",
          "This handbook explains the safe editing workflow.",
          "",
          '### 🚫 The "DO NOT TOUCH" Red List Matrix',
          "Users and Settings are not all-or-nothing.",
          "",
          "## 2. Responsive Mode Switcher(Desktop / Tablet / Mobile)",
          "",
          "Preview layouts before publishing.",
        ].join("\n"),
      },
    };
    const html = await buildGuidebookHtml(editorialSnapshot);
    expect(html).not.toContain("🚫");
    expect(html).toContain('<header class="chapter-intro chapter-intro--first"><h2');
    expect(html).toContain('<header class="chapter-intro"><h2');
    expect(html).toContain("Responsive Mode Switcher (Desktop / Tablet / Mobile)");
    expect(html).toContain('class="task-heading task-heading--editorial">About This Handbook</h3>');
    expect(html).toContain("text-indent: 0");
    expect(html).toContain("font-family: inherit");
    expect(html).toContain("border: 0 !important");
  });

  it("turns tips into quiet callouts and removes the screenshot badge", async () => {
    const tipSnapshot = {
      ...snapshot,
      guidebook: {
        ...snapshot.guidebook!,
        markdown: "## 1. Safety\n\n### Sign in\n\n*Tip: Never share your administrator password by email or chat.*",
      },
    };
    const html = await buildGuidebookHtml(tipSnapshot);
    expect(html).toContain('<aside class="tip-callout"><strong>Tip</strong><p>Never share');
    expect(html).not.toContain('content: "SCREEN"');
    expect(html).toContain("max-width: 100%");
    expect(html).toContain("justify-items: center");
  });

  it("renders a paginated PDF", async () => {
    const screenshot = `data:image/png;base64,${(await readFile("El1-Step-add.png")).toString("base64")}`;
    const pdf = await generateGuidebookPdf({
      ...snapshot,
      guidebook: {
        ...snapshot.guidebook!,
        markdown: [
          "## 1. Getting Started, Access & Safety",
          "",
          "### About This Handbook",
          "",
          "This section explains how to use the handbook safely and how each task connects its written instructions to the visual evidence captured from the website.",
          "",
          '### 🚫 The "DO NOT TOUCH" Red List Matrix',
          "",
          "Users and Settings are not all-or-nothing. These areas stay off-limits to non-technical staff.",
          "",
          "| Restricted Area | Why It Is Dangerous | What To Do Instead |",
          "| --- | --- | --- |",
          "| **Plugins Menu** | Updating plugins can break layout styling. | Contact Shinjiru Support. |",
          "| **Appearance → Themes** | Changing themes resets page layouts. | Do not change the configured theme. |",
          "",
          "## 2. Pages & Content",
          "",
          "Pages are the permanent parts of the website. Use this workflow to create a page without disturbing existing content.",
          "",
          "### 2.1 Create a new page",
          "",
          "1. In the left sidebar, click **Pages**, then **Add Page** [Add Page].",
          "2. Enter a clear page title.",
          "3. Save the page as a draft before adding content.",
          "",
          `![Figure 2.1 — Add Page](${screenshot})`,
          "",
          "*Figure 2.1 — Add Page*",
          "",
          "*Tip: Never share your administrator password by email or chat. Use a password manager, and log out when you finish on a shared computer.*",
        ].join("\n"),
      },
    });
    if (process.env.PDF_TEST_OUTPUT) await writeFile(process.env.PDF_TEST_OUTPUT, pdf.bytes);
    expect(pdf.bytes.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.bytes.includes(Buffer.from("/DCTDecode"))).toBe(true);
    expect(pdf.pages).toBeGreaterThanOrEqual(3);
    expect(pdf.fileName).toMatch(/^example\.test-wordpress-guidebook-v17-\d{8}T\d{6}Z\.pdf$/);
  }, 60_000);

  it("builds preview HTML from the same PDF template using same-origin screenshot URLs", async () => {
    const previewSnapshot: ScanSnapshot = {
      ...snapshot,
      id: "scan-preview-1",
      guidebook: {
        ...snapshot.guidebook!,
        markdown: [
          "## 1. Pages",
          "",
          "### 1.1 Add a page",
          "",
          "1. Click **Add Page**.",
          "",
          "![Figure 1.1 — Add Page](/api/scans/scan-preview-1/screens/scans/scan-preview-1/screens/step-1.png)",
          "",
          "*Figure 1.1 — Add Page*",
          "",
          "![Untrusted](https://evil.example/track.png)",
        ].join("\n"),
      },
    };
    const html = await buildGuidebookHtml(previewSnapshot, { mode: "preview", scriptNonce: "test-nonce-123" });
    expect(html).toContain('id="guidebook-print-css"');
    expect(html).toContain('data-pagedjs-ignore');
    expect(html).toContain('src="/api/assets/pagedjs?v=0.4.3" nonce="test-nonce-123"');
    expect(html).toContain('<script nonce="test-nonce-123">');
    expect(html).toContain('src="/brand/shinjiru-logo.png"');
    expect(html).toContain('src="/api/scans/scan-preview-1/screens/scans/scan-preview-1/screens/step-1.png"');
    expect(html).not.toContain("https://evil.example/track.png");
    expect(html).toContain("Screenshot unavailable: Untrusted");
    expect(html).toContain('class="front"');
    expect(html).toContain('class="guidebook-end"');
  });

  it("omits hiddenChapters and renumbers remaining chapters in Cover, TOC, and body", async () => {
    const filteredSnapshot: ScanSnapshot = {
      ...snapshot,
      limits: {
        ...snapshot.limits,
        hiddenChapters: ["blog-posts"],
      },
      guidebook: {
        ...snapshot.guidebook!,
        markdown: [
          "## 1. Welcome",
          "",
          "### 1.1 Sign In",
          "",
          "Open wp-admin.",
          "",
          "## 2. Blog Posts",
          "",
          "### 2.1 Add Post",
          "",
          "Write an article.",
          "",
          "## 3. Products & Orders",
          "",
          "### 3.1 Add Product",
          "",
          "Open Products.",
        ].join("\n"),
      },
    };
    const html = await buildGuidebookHtml(filteredSnapshot, { mode: "preview" });
    expect(html).toContain("<dd>2 Chapters</dd>");
    expect(html).not.toContain("Blog Posts");
    expect(html).toContain('<span class="toc-num">02</span><span class="toc-label">Products &amp; Orders</span>');
    expect(html).toContain('<span class="task-code">2.1</span>');
  });
});
