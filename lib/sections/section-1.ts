/**
 * Section 1 — Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix.
 * Static content (no screenshots): about, safe updates, red list matrix,
 * golden rules, glossary. The synthesizer calls renderWelcomeSection first,
 * then section-2, so Section 1 flows continuously into Section 2.
 */
import type { SectionModule } from "./types";

export interface WelcomeRenderArgs {
  domain: string;
  businessType: string;
  exampleFileStem: string;
}

export function renderWelcomeSection(args: WelcomeRenderArgs): string {
  const { domain, businessType, exampleFileStem } = args;
  let md = `## 1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix\n\n`;
  md += `### About This Handbook\n`;
  md += `This handbook is your step-by-step guide to managing **${domain}**, a **${businessType.toLowerCase()}** built on WordPress with Elementor as the visual page builder. You do not need any technical background to use this guide. Every instruction names the exact menu, button, or panel to click — follow each step in order and your changes will go smoothly.\n\n`;

  md += `### What Non-Technical Staff Can Safely Update\n`;
  md += `- **Page Text & Headlines**: Update descriptions, contact information, operating hours, and announcements.\n`;
  md += `- **Photos & Media**: Upload compressed banners, gallery photos, and downloadable PDF brochures.\n`;
  md += `- **Products / Catalog Items**: Add new listings, update descriptions, and replace feature images.\n`;
  md += `- **Customer Messages**: Read and export inbound contact form submissions.\n\n`;

  md += `### 🚫 The "DO NOT TOUCH" Red List Matrix\n`;
  md += `To protect your website from crashes or security vulnerabilities, non-technical staff must never modify the following areas:\n\n`;
  md += `| Restricted Area | Why It Is Dangerous | What To Do Instead |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Plugins Menu** | Adding, updating, or deleting plugins can crash the site or break layout styling. | Contact Shinjiru Support for plugin updates. |\n`;
  md += `| **Appearance -> Themes** | Changing themes resets page layouts, styling, and navigation headers. | Do not touch. Theme structure is pre-configured. |\n`;
  md += `| **Settings -> Permalinks** | Changing URL structures breaks all Google search rankings and creates 404 errors. | Keep default permalink settings untouched. |\n`;
  md += `| **Custom Fields (ACF)** | Editing field definitions disconnects custom catalog data from page templates. | Fill in custom field data in individual posts only. |\n`;
  md += `| **Users (Roles)** | Changing administrative roles can accidentally lock you out of the website. | Request user additions through Shinjiru support. |\n\n`;

  md += `### 🛡️ 8 Golden Rules of Safe Editing\n`;
  md += `1. **Always Preview First**: Never click *Update* or *Publish* without reviewing your changes in *Preview* mode.\n`;
  md += `2. **Edit One Item at a Time**: Complete and verify one page before moving to the next.\n`;
  md += `3. **Paste as Plain Text**: When copying text from Microsoft Word, email, or other websites, always use \`Ctrl + Shift + V\` (or \`Cmd + Shift + V\`) to strip hidden fonts and formatting.\n`;
  md += `4. **Compress Images Before Upload**: Keep all uploaded images under 250 KB (use WebP or compressed JPG) to ensure lightning-fast mobile loading.\n`;
  md += `5. **Use Descriptive File Names**: Name files \`${exampleFileStem}-about-hero.jpg\` instead of \`IMG_9942.jpg\` for better Google SEO ranking.\n`;
  md += `6. **Fill in Alt Text**: Always provide a 3–5 word description in the *Alternative Text* field for every uploaded photo.\n`;
  md += `7. **Purge Site Cache After Updating**: If changes do not show up immediately, purge site cache in the top admin bar.\n`;
  md += `8. **Check in an Incognito / Private Window**: Always verify your final updates on both desktop and mobile in a fresh private browser tab.\n\n`;

  // 1b. Glossary — embedded within section 1
  md += `### Plain English Glossary\n\n`;
  md += `Before editing your site, learn these 10 key terms:\n\n`;
  md += `| WordPress Term | What It Actually Means |\n`;
  md += `| :--- | :--- |\n`;
  md += `| **Dashboard** | The main administrative control room that appears immediately after logging in. |\n`;
  md += `| **Left Sidebar** | The dark vertical navigation bar on the left side of your screen containing all section links. |\n`;
  md += `| **Page** | A permanent, static website page (e.g. *Home*, *About Us*, *Services*, *Contact*). |\n`;
  md += `| **Post** | A dynamic date-based news article, blog post, or company announcement. |\n`;
  md += `| **Media Library** | The central folder where all images, logos, PDF brochures, and graphics are stored. |\n`;
  md += `| **Draft** | A work-in-progress page saved privately inside WordPress that website visitors cannot see. |\n`;
  md += `| **Preview** | A temporary test view allowing you to see how your changes look on the live site before saving. |\n`;
  md += `| **Publish / Update** | The button that permanently saves your changes and makes them visible to the public. |\n`;
  md += `| **Elementor** | The visual drag-and-drop page builder used to edit all pages on this website. |\n`;
  md += `| **Trash** | The temporary holding bin for deleted items (similar to the Recycle Bin on your computer). |\n\n`;

  return md;
}

export const section1: SectionModule = {
  id: "welcome",
  title: "Welcome & Safety",
  guideTitle: "1. Welcome, Purpose & The 'DO NOT TOUCH' Red List Matrix",
  tocLine: `- [1. Welcome, Purpose & The "DO NOT TOUCH" Red List Matrix](#1-welcome)`,
  fixedStepsCount: 1,
  buildSteps(_ctx, startIndex) {
    return { steps: [], nextIndex: startIndex };
  },
  ownsPlanStep(_step) {
    return false;
  },
  findExecutedStep(_steps, _usedIds) {
    return undefined;
  },
  takes: [],
  renderGuide: (ctx) =>
    renderWelcomeSection({
      domain: ctx.domain,
      businessType: ctx.businessType,
      exampleFileStem: ctx.exampleFileStem,
    }),
};
