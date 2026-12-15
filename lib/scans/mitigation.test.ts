import { describe, expect, it } from "vitest";
import {
  cleanDisplayGuidebookMarkdown,
  cleanPreparedForTitle,
  cleanPublicWebsiteUrl,
  repairDanglingChapterReferences,
  stripAnnotationBracketTokens,
} from "./display-helpers";
import { resolveContextualDemoValues } from "../ai/contextual-edits";
import { KNOWN_MISTAKES_LEDGER, buildVisionMistakeChecklistForStep } from "../ai/known-mistakes-ledger";
import { renderSectionsManage } from "../sections/section-3-elementor-6";
import { renderButtonsSection } from "../sections/section-3-elementor-5";
import { renderBlogSection } from "../sections/section-4-blog";
import { renderWelcomeSection } from "../sections/section-1";
import { renderDashboardSection } from "../sections/section-2";
import { renderPagesDirectory } from "../sections/section-3-entry";

describe("Guidebook QA mitigation helpers", () => {
  it("strips WordPress admin chrome from Colophon Prepared For title", () => {
    expect(
      cleanPreparedForTitle(
        "Dashboard ‹ Engineering Equipment Supplier in Asia — WordPress",
        "Multico Asia",
        "mmssg.multicoasia.com",
      ),
    ).toBe("Multico Asia");

    expect(
      cleanPreparedForTitle("Dashboard ‹ Ficus ES Solutions", undefined, "ficusv3.six.my"),
    ).toBe("Ficus ES Solutions");
  });

  it("normalizes /wp-admin/ URLs into clean public website URLs", () => {
    expect(cleanPublicWebsiteUrl("https://www.mmssg.multicoasia.com/wp-admin/")).toBe(
      "https://www.mmssg.multicoasia.com",
    );
    expect(cleanPublicWebsiteUrl("https://ficusv3.six.my/wp-admin")).toBe("https://ficusv3.six.my");
  });

  it("strips square-bracket annotation tokens while preserving Markdown links and images", () => {
    const raw =
      "1. Go to [`https://site.my/wp-admin/`](https://site.my/wp-admin/).\n" +
      "2. Type your username in the **Username** field [Username Field].\n" +
      "3. Click **Add Page** [Add Page] or [Edit with Elementor].\n\n" +
      "![Figure 1.1 — Login](/api/scans/123/screens/scans/123/screens/step-1.png)";
    const cleaned = stripAnnotationBracketTokens(raw);
    expect(cleaned).not.toContain("[Username Field]");
    expect(cleaned).not.toContain("[Add Page]");
    expect(cleaned).not.toContain("[Edit with Elementor]");
    expect(cleaned).toContain("[`https://site.my/wp-admin/`](https://site.my/wp-admin/)");
    expect(cleaned).toContain("![Figure 1.1 — Login](/api/scans/123/screens/scans/123/screens/step-1.png)");
  });

  it("repairs dangling Chapter 13/18/19 cross-references in 11-chapter scope while keeping valid chapters", () => {
    const sample11 = [
      "## 1. Getting Started",
      "Users and Settings are not all-or-nothing. Chapter 18 explains the user tasks you may do, and Chapter 19 explains the settings you may review.",
      "This guide does not show the editor here; Chapter 13 covers saving, updating, and publishing.",
      "Chapter 4 explains the editor screen before you change anything.",
      "## 11. Add and Remove Sections",
    ].join("\n\n");

    const fixed = cleanDisplayGuidebookMarkdown(sample11);
    expect(fixed).not.toMatch(/Chapter 13|Chapter 18|Chapter 19/);
    expect(fixed).toContain("Chapter 4 explains the editor screen");
  });

  it("generates scope-aware prose natively in Sections 1, 2, and 3 when Chapters 13/18/19 are disabled", () => {
    const s1 = renderWelcomeSection({
      domain: "ficusv3.six.my",
      businessType: "Air Filtration",
      exampleFileStem: "ficusv3",
    });
    const s2 = renderDashboardSection({
      renderScreenshot: () => "",
      missingNote: "",
    });
    const s3 = renderPagesDirectory({
      renderScreenshot: () => "",
      missingNote: "",
    });

    expect(s1).not.toMatch(/Chapter 18|Chapter 19/);
    expect(s2).not.toMatch(/Chapters 18 and 19/);
    expect(s3).not.toMatch(/Chapter 13/);
  });

  it("produces unmistakable DEMO HEADLINE replacement (ERR-003) and concise same-domain CTA edits", async () => {
    const mixed = await resolveContextualDemoValues({
      siteUrl: "https://ficusv3.six.my/wp-admin",
      originalHeadline: "Reliable Air Filtration Solutions for Cleaner Workplaces",
      originalButtonLabel: "Get Started",
      candidateInternalUrls: ["https://ficusv3.six.my/contact-us/"],
    });

    expect(mixed.headline).toBe("Demo Headline");
    expect(mixed.buttonLabel).not.toMatch(/demo|test/i);
    expect(mixed.buttonLabel.length).toBeLessThanOrEqual(14);
    expect(mixed.buttonUrl).toBe("https://ficusv3.six.my/contact-us/");

    const upper = await resolveContextualDemoValues({
      siteUrl: "https://mmssg.multicoasia.com/wp-admin",
      originalHeadline: "YOUR TRUSTED PARTNER PROVIDING ENGINEERING EQUIPMENT",
      originalButtonLabel: "EXPLORE NOW",
    });
    expect(upper.headline).toBe("DEMO HEADLINE");
  });

  it("maintains all 20 reported QA regressions in KNOWN_MISTAKES_LEDGER and builds step checklists", () => {
    expect(KNOWN_MISTAKES_LEDGER.map((m) => m.id)).toEqual([
      "ERR-001",
      "ERR-002",
      "ERR-003",
      "ERR-004",
      "ERR-005",
      "ERR-006",
      "ERR-007",
      "ERR-008",
      "ERR-009",
      "ERR-010",
      "ERR-011",
      "ERR-012",
      "ERR-013",
      "ERR-014",
      "ERR-015",
      "ERR-016",
      "ERR-017",
      "ERR-018",
      "ERR-019",
      "ERR-020",
      "ERR-021",
      "ERR-022",
      "ERR-023",
    ]);
    const checklist = buildVisionMistakeChecklistForStep({
      id: "el4-open-library",
      stepNumber: 21,
      sectionTitle: "9. Change Images",
      title: "Open the Media Library",
      instruction: "Click Media Library",
      urlPath: "post.php?post=24&action=elementor",
      action: "click",
      highlightSelectors: [],
      labels: ["Media Library"],
      figureCaption: "Figure 21",
    });
    expect(checklist).toContain("[ERR-001]");
    expect(checklist).toContain("[ERR-002]");
    expect(checklist).toContain("[ERR-005]");
    expect(checklist).toContain("[ERR-019]");
    expect(checklist).toContain("[ERR-020]");
    expect(checklist).toContain("[ERR-021]");
  });

  it("renders clean 10.1 heading instead of scraped button label and includes 11.7 section removal", () => {
    const ch10 = renderButtonsSection({
      domain: "mmssg.multicoasia.com",
      steps: [
        {
          step: {
            id: "el5-select-button",
            stepNumber: 23,
            sectionTitle: "10. Update Buttons and Links",
            title: "Select the CTA Button",
            instruction: "Click the standout call-to-action button [CTA Button] on the canvas to select it.",
            urlPath: "post.php?post=24&action=elementor",
            action: "click",
            highlightSelectors: [],
            labels: ["Read more"],
            figureCaption: "Figure 23 — Select the CTA Button",
          },
          screenshotUrl: "/api/scans/1/screens/scans/1/screens/step-23.png",
          success: true,
        },
      ],
      renderScreenshot: () => "![fig](shot.png)\n\n",
      missingNote: "MISSING\n\n",
    });

    expect(ch10).toContain("### 10.1 Select the CTA Button");
    expect(ch10).not.toContain("### 10.1 Read more");
    expect(ch10).toContain("**Read more**");

    const ch11 = renderSectionsManage({
      domain: "mmssg.multicoasia.com",
      steps: [],
      renderScreenshot: () => "",
      missingNote: "MISSING\n\n",
    });
    expect(ch11).toContain("Remove an Unwanted Section");
    expect(ch11).toContain("Delete");

    // Simulate claimGuideSteps stripping the notApplicable step so blog-featured-image is absent
    const ch15 = renderBlogSection({
      steps: [
        {
          step: {
            id: "blog-scheduling",
            stepNumber: 48,
            sectionTitle: "15. Blog Posts",
            title: "Scheduling",
            instruction: "Under Publish, click Immediately.",
            urlPath: "edit.php",
            action: "click",
            highlightSelectors: [],
            labels: ["Scheduling"],
            figureCaption: "Figure 48 — Scheduling",
          },
          screenshotUrl: "/api/scans/1/screens/step-48.png",
          success: true,
        },
      ],
      renderScreenshot: (_s, title, fig) => `![Figure ${fig} — ${title}](shot.png)\n\n`,
      missingNote: "MISSING\n\n",
    });
    expect(ch15).not.toMatch(/featured image/i);
    expect(ch15).toContain("### 15.6 Scheduling");
  });
});
