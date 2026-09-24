import type { Page } from "playwright";
import { callLlm, detectLlmConfig, extractJson } from "./provider";

export interface PageInteractiveState {
  url: string;
  title: string;
  menuItems: Array<{ text: string; href: string; selector?: string }>;
  subMenus: Array<{ parentText: string; text: string; href: string }>;
  buttons: Array<{ text: string; selector: string }>;
  tabs: Array<{ text: string; selector: string }>;
  headings: string[];
  tableRows: string[];
}

export type AgentAction =
  | { action: "navigate"; url: string; description: string }
  | { action: "click"; selector: string; description: string }
  | { action: "type"; selector: string; text: string; description: string }
  | {
      action: "screenshot";
      stepName: string;
      caption: string;
      highlightSelectors?: string[];
      instruction?: string;
    }
  | { action: "finish"; summary: string };

export interface AgentExecutionResult {
  steps: Array<{
    stepNumber: number;
    title: string;
    description: string;
    url: string;
    actionType: string;
    highlightSelectors?: string[];
    screenshotUrl?: string;
    screenshotKey?: string;
  }>;
  summary: string;
}

/**
 * Extracts a token-efficient representation of visible WordPress admin UI elements.
 */
export async function extractWordPressPageState(page: Page): Promise<PageInteractiveState> {
  return page.evaluate(() => {
    try {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };

      const url = window.location.href;
      const title = document.title.replace(/\s*[‹—-]\s*WordPress\s*$/i, "").trim();

      // 1. Admin Menu Items
      const menuItems: Array<{ text: string; href: string; selector?: string }> = [];
      document.querySelectorAll("#adminmenu > li.menu-top").forEach((li) => {
        const link = li.querySelector("a.menu-top");
        if (link) {
          const text = (link.textContent || "").replace(/\d+/g, "").trim();
          const href = (link as HTMLAnchorElement).href;
          const id = li.id ? `#${li.id} a.menu-top` : undefined;
          if (text && href) {
            menuItems.push({ text, href, selector: id });
          }
        }
      });

      // 2. Submenus
      const subMenus: Array<{ parentText: string; text: string; href: string }> = [];
      document.querySelectorAll("#adminmenu > li.menu-top.wp-has-current-submenu ul.wp-submenu li a, #adminmenu > li.menu-top.opensub ul.wp-submenu li a").forEach((a) => {
        const text = (a.textContent || "").replace(/\d+/g, "").trim();
        const href = (a as HTMLAnchorElement).href;
        const parent = (a.closest("li.menu-top")?.querySelector("a.menu-top")?.textContent || "").replace(/\d+/g, "").trim();
        if (text && href) {
          subMenus.push({ parentText: parent, text, href });
        }
      });

      // 3. Action Buttons (Filtered from notice/promo spam)
      const buttons: Array<{ text: string; selector: string }> = [];
      const spamRegex = /★|give up to|\$|rate now|review|deserved it|upgrade|pro|dismiss|donate|buy now|feedback|newsletter|subscribe/i;

      document.querySelectorAll(".page-title-action, .wrap .add-new-h2, #wpbody-content input[type='submit'], #wpbody-content .button-primary, #wpbody-content .button-secondary, .upload-view-toggle").forEach((btn, idx) => {
        if (btn.closest(".notice, .update-nag, [class*='notice'], [class*='promo'], [class*='upsell'], [class*='banner'], .review-notice, .e-notice")) {
          return;
        }
        const text = (btn.textContent || (btn as HTMLInputElement).value || "").trim();
        if (text && text.length < 40 && !spamRegex.test(text)) {
          const id = btn.id ? `#${btn.id}` : btn.className ? `.${btn.className.split(" ").filter((c) => c && !c.includes(":")).join(".")}` : undefined;
          buttons.push({ text, selector: id || `button, input[type='submit']:nth-of-type(${idx + 1})` });
        }
      });

      // 4. Tabs & Navigation
      const tabs: Array<{ text: string; selector: string }> = [];
      document.querySelectorAll(".nav-tab-wrapper .nav-tab, .product_data_tabs li a, .category-tabs li a").forEach((tab, idx) => {
        const text = (tab.textContent || "").trim();
        if (text) {
          const href = (tab as HTMLAnchorElement).getAttribute("href");
          tabs.push({ text, selector: href ? `a[href="${href}"]` : `.nav-tab:nth-of-type(${idx + 1})` });
        }
      });

      // 5. Headings
      const headings: string[] = [];
      document.querySelectorAll(".wrap > h1, .wrap > h2, #wpbody-content h1, #wpbody-content h2").forEach((h) => {
        const text = (h.textContent || "").trim();
        if (text && !headings.includes(text)) {
          headings.push(text);
        }
      });

      // 6. Table rows / List items (first 5)
      const tableRows: string[] = [];
      document.querySelectorAll(".wp-list-table tbody tr").forEach((tr, idx) => {
        if (idx < 5) {
          const titleEl = tr.querySelector(".row-title, strong a, .title a");
          const title = (titleEl?.textContent || "").trim();
          if (title) tableRows.push(title);
        }
      });

      return {
        url,
        title,
        menuItems,
        subMenus,
        buttons,
        tabs,
        headings,
        tableRows,
      };
    } catch {
      return {
        url: window.location.href,
        title: "",
        menuItems: [],
        subMenus: [],
        buttons: [],
        tabs: [],
        headings: [],
        tableRows: [],
      };
    }
  }).catch(() => ({
    url: page.url(),
    title: "",
    menuItems: [],
    subMenus: [],
    buttons: [],
    tabs: [],
    headings: [],
    tableRows: [],
  }));
}

/**
 * Uses Nemotron 3 Ultra (or LLM Provider) to decide the next action based on designer prompt & live page state.
 */
export async function decideNextAgentAction(
  designerPrompt: string,
  state: PageInteractiveState,
  history: Array<{ action: string; description: string; url: string }>,
  siteBaseUrl: string,
): Promise<AgentAction> {
  const config = detectLlmConfig();

  if (config && config.apiKey) {
    try {
      const systemPrompt = `You are an Autonomous AI WordPress Automation Browser Agent producing Shinjiru-standard client website handbooks.
Your job is to inspect the current WordPress page state and execute the designer's natural language instruction step-by-step using Playwright browser actions.

CRITICAL GUIDEBOOK MENTALITY RULES:
1. A single screenshot is NEVER enough for a complete client handbook. You must capture a complete MULTI-STEP USER JOURNEY (at least 2 to 4 sequential screenshots) showing:
   - Step 1: Viewing / managing existing records (e.g. list table, status).
   - Step 2: Navigating to the creation or edit screen (e.g. clicking 'Add New' or 'Edit').
   - Step 3: Configuring key fields / options (e.g. title, search, upload, categories).
   - Step 4: Saving / publishing / updating.
2. When capturing a screenshot:
   - Provide 1 to 3 "highlightSelectors" pointing to the exact controls the client must focus on.
   - Format instructions with lettered callouts: (a) -> (b) -> (c).
   - Example: "View active list (a) -> Click Add New Plugin button (b)."
3. DO NOT call "finish" until at least 2 relevant sequential screenshots have been captured for the topic.

Available Actions:
- {"action": "navigate", "url": "<url>", "description": "<what to do>"} -> Go to a specific admin URL.
- {"action": "click", "selector": "<css_selector>", "description": "<what to click>"} -> Click a button or tab (e.g. Add New, Upload).
- {"action": "screenshot", "stepName": "<short title>", "caption": "<step instruction with (a) -> (b) -> (c) arrows>", "highlightSelectors": ["<selector_a>", "<selector_b>"], "instruction": "<step text with (a) -> (b) -> (c) breakdown>"}
- {"action": "finish", "summary": "<brief summary of what was completed>"}

Return ONLY a valid JSON object matching one of the action formats above.`;

      const userPrompt = `DESIGNER INSTRUCTION: "${designerPrompt || "Explore WordPress admin and document key sections"}"

CURRENT PAGE STATE:
- URL: ${state.url}
- Title: ${state.title}
- Available Admin Menus: ${JSON.stringify(state.menuItems.map((m) => ({ text: m.text, href: m.href })))}
- Current Submenus: ${JSON.stringify(state.subMenus.map((s) => ({ text: s.text, href: s.href })))}
- Action Buttons: ${JSON.stringify(state.buttons)}
- Tabs / Panels: ${JSON.stringify(state.tabs)}
- Content Headings: ${JSON.stringify(state.headings)}
- Visible Items / Table Rows: ${JSON.stringify(state.tableRows)}

ACTIONS ALREADY PERFORMED:
${history.length > 0 ? history.map((h, i) => `${i + 1}. [${h.action}] ${h.description} (${h.url})`).join("\n") : "None yet."}

What is the NEXT best browser action? Respond with a single JSON object.`;

      const responseText = await callLlm(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        { temperature: 0.1, jsonMode: true }
      );

      const parsed = extractJson<AgentAction>(responseText);
      if (parsed && parsed.action) {
        return parsed;
      }
    } catch (err) {
      console.warn("LLM dynamic action decision failed, falling back to rule-based agent:", err);
    }
  }

  // Smart Heuristic Fallback
  return fallbackNextAction(designerPrompt, state, history, siteBaseUrl);
}

/**
 * Intelligent rule-based fallback generating complete 2 to 4 step user journeys.
 */
function fallbackNextAction(
  designerPrompt: string,
  state: PageInteractiveState,
  history: Array<{ action: string; description: string; url: string }>,
  siteBaseUrl: string,
): AgentAction {
  const promptLower = (designerPrompt || "").toLowerCase();
  const screenshotCount = history.filter((h) => h.action === "screenshot").length;

  // Check keywords
  const isPlugins = promptLower.includes("plugin");
  const isWoo = promptLower.includes("product") || promptLower.includes("woo") || promptLower.includes("shop");
  const isPosts = promptLower.includes("post") || promptLower.includes("blog");
  const isMenu = promptLower.includes("menu");
  const isElementor = promptLower.includes("elementor") || promptLower.includes("builder") || state.url.includes("action=elementor");
  const isPages = promptLower.includes("page") || isElementor;

  // ==========================================
  // 1. PLUGINS WORKFLOW (3-Step Journey)
  // ==========================================
  if (isPlugins) {
    if (!state.url.includes("plugins.php") && !state.url.includes("plugin-install.php")) {
      const pluginMenu = state.menuItems.find((m) => m.text.toLowerCase().includes("plugin"));
      const targetUrl = pluginMenu ? pluginMenu.href : new URL("wp-admin/plugins.php", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: targetUrl,
        description: "Navigate to Installed Plugins list",
      };
    }

    if (state.url.includes("plugins.php") && !state.url.includes("plugin-install.php")) {
      if (screenshotCount === 0) {
        return {
          action: "screenshot",
          stepName: "1. Installed Plugins Overview",
          caption: "Review active plugins list (a) and click Add New Plugin (b) to install extensions.",
          highlightSelectors: [".wp-list-table", ".page-title-action, a[href*='plugin-install.php']"],
          instruction: "To manage plugins, view active list (a) -> Click the Add Plugin button at the top (b).",
        };
      }

      // Step 2: Navigate to Add Plugin screen
      const installUrl = new URL("wp-admin/plugin-install.php", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: installUrl,
        description: "Navigate to Add New Plugin screen",
      };
    }

    if (state.url.includes("plugin-install.php")) {
      if (screenshotCount === 1) {
        return {
          action: "screenshot",
          stepName: "2. Search & Install Plugin from Repository",
          caption: "Search plugin by keyword (a) -> Click Install Now on chosen extension (b) -> Or click Upload Plugin (c).",
          highlightSelectors: ["#search-plugins, input[name='s']", ".plugin-card:first-child .install-now", ".upload-view-toggle"],
          instruction: "Type plugin name in search box (a) -> Click Install Now (b) -> Click Activate once installed.",
        };
      }

      if (screenshotCount === 2) {
        return {
          action: "screenshot",
          stepName: "3. Upload Custom Plugin ZIP",
          caption: "Click Upload Plugin (a) -> Click Choose File to select zip (b) -> Click Install Now (c).",
          highlightSelectors: [".upload-view-toggle", ".wp-upload-form input[type='file']", ".wp-upload-form input[type='submit']"],
          instruction: "To upload premium plugin, click Upload Plugin (a) -> Choose zip file (b) -> Click Install Now (c).",
        };
      }
    }

    return { action: "finish", summary: "Captured complete plugin management and installation workflow" };
  }

  // ==========================================
  // 2. WOOCOMMERCE PRODUCTS (3-Step Journey)
  // ==========================================
  if (isWoo) {
    if (!state.url.includes("post_type=product")) {
      const wooMenu = state.menuItems.find((m) => m.text.toLowerCase().includes("product"));
      const targetUrl = wooMenu ? wooMenu.href : new URL("wp-admin/edit.php?post_type=product", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: targetUrl,
        description: "Navigate to WooCommerce Products Catalog",
      };
    }

    if (state.url.includes("edit.php?post_type=product")) {
      if (screenshotCount === 0) {
        return {
          action: "screenshot",
          stepName: "1. Product Catalog & Inventory List",
          caption: "Hover product title to edit (a) -> Check price/stock status (b) -> Click Add New Product (c).",
          highlightSelectors: [".wp-list-table", ".column-price, .column-is_in_stock", ".page-title-action"],
          instruction: "To view products, browse catalog (a) -> Click product title to edit or click Add New Product (b).",
        };
      }

      const addProductUrl = new URL("wp-admin/post-new.php?post_type=product", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: addProductUrl,
        description: "Navigate to Add New Product Editor",
      };
    }

    if (state.url.includes("post-new.php?post_type=product")) {
      if (screenshotCount === 1) {
        return {
          action: "screenshot",
          stepName: "2. Product Details & Pricing",
          caption: "Enter product title (a) -> Set regular price (b) -> Configure inventory tab (c) -> Click Publish (d).",
          highlightSelectors: ["#title", "#_regular_price, input[name='_regular_price']", ".inventory_tab", "#publish"],
          instruction: "Enter Product Title (a) -> Enter Regular Price (b) -> Manage inventory (c) -> Click Publish (d).",
        };
      }
    }

    return { action: "finish", summary: "Captured WooCommerce product catalog and creation steps" };
  }

  // ==========================================
  // 3. POSTS / BLOG / NEWS (3-Step Journey)
  // ==========================================
  if (isPosts) {
    if (!state.url.includes("post") && !state.url.includes("edit.php")) {
      const postMenu = state.menuItems.find((m) => m.text.toLowerCase().includes("post"));
      const targetUrl = postMenu ? postMenu.href : new URL("wp-admin/edit.php", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: targetUrl,
        description: "Navigate to Blog Posts",
      };
    }

    if (state.url.includes("edit.php") && !state.url.includes("post-new.php")) {
      if (screenshotCount === 0) {
        return {
          action: "screenshot",
          stepName: "1. Blog Posts Overview",
          caption: "View all published posts and categories (a) -> Click Add New Post (b).",
          highlightSelectors: [".wp-list-table", ".page-title-action"],
          instruction: "Go to Posts -> All Posts -> Review existing articles (a) -> Click Add New Post (b).",
        };
      }

      const addPostUrl = new URL("wp-admin/post-new.php", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: addPostUrl,
        description: "Navigate to Add New Post Editor",
      };
    }

    if (state.url.includes("post-new.php")) {
      if (screenshotCount === 1) {
        return {
          action: "screenshot",
          stepName: "2. Post Content & Featured Image",
          caption: "Enter post title in (a) -> Add content in editor (b) -> Set featured image (c) -> Click Publish (d).",
          highlightSelectors: ["#title, .editor-post-title", "#content, .block-editor-writing-flow", "#postimagediv, .editor-post-featured-image", "#publish, .editor-post-publish-button"],
          instruction: "Put title in (a) -> Put content in (b) -> Set featured image (c) -> Click Publish button (d).",
        };
      }
    }

    return { action: "finish", summary: "Captured blog post management and creation workflow" };
  }

  // ==========================================
  // 4. MENU / NAVIGATION (2-Step Journey)
  // ==========================================
  if (isMenu) {
    if (!state.url.includes("nav-menus.php")) {
      const targetUrl = new URL("wp-admin/nav-menus.php", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: targetUrl,
        description: "Navigate to Menus screen",
      };
    }

    if (screenshotCount === 0) {
      return {
        action: "screenshot",
        stepName: "1. Adding Pages to Menu",
        caption: "Tick desired page in left panel (a) -> Click Add to Menu button (b) -> Drag into position (c).",
        highlightSelectors: ["#add-page", "#submit-posttype-page", "#menu-to-edit"],
        instruction: "Go to Appearance -> Menus -> Tick desired page (a) -> Click Add to Menu (b).",
      };
    }

    if (screenshotCount === 1) {
      return {
        action: "screenshot",
        stepName: "2. Saving Menu Hierarchy",
        caption: "Reorder menu hierarchy (a) -> Click Save Menu button to apply changes live (b).",
        highlightSelectors: ["#menu-to-edit", "#save_menu_header, #save_menu_footer"],
        instruction: "Arrange menu order (a) -> Click the blue Save Menu button (b).",
      };
    }

    return { action: "finish", summary: "Captured complete menu management workflow" };
  }

  // ==========================================
  // 5. PAGES & ELEMENTOR VISUAL BUILDER (3 to 4 Step Journey)
  // ==========================================
  if (isPages || isElementor) {
    if (state.url.includes("action=elementor")) {
      if (screenshotCount === 0 || screenshotCount === 1) {
        return {
          action: "screenshot",
          stepName: "Elementor Visual Editor Anatomy & Widget Library",
          caption: "Elementor Visual Workspace: Select widgets from left library [Widget Library], edit live canvas [Visual Canvas], view document structure [Structure / Navigator], and click Update to save live [Update / Publish].",
          highlightSelectors: [
            "#elementor-panel, .elementor-panel",
            "#elementor-preview-responsive-wrapper, #elementor-preview-iframe",
            "#elementor-navigator, .elementor-navigator",
            "#elementor-panel-saver-button-publish, #elementor-panel-footer-saver-publish",
          ],
          instruction: "Select widgets from left library [Widget Library] -> Edit live canvas [Visual Canvas] -> Use Structure [Structure / Navigator] -> Click Update [Update / Publish].",
        };
      }

      if (screenshotCount === 2) {
        return {
          action: "screenshot",
          stepName: "Elementor Content Editing & Responsive Mode",
          caption: "Widget Inspector: Edit text & images under Content tab [Widget Settings], preview responsive mobile mode [Responsive Mode], and access revision history [Revision History].",
          highlightSelectors: [
            ".elementor-tab-control-content, .elementor-panel-navigation",
            "#elementor-panel-footer-responsive, .elementor-responsive-switcher",
            "#elementor-panel-footer-history, [aria-label*='history' i]",
          ],
          instruction: "Select element -> Edit Content/Style tabs [Widget Settings] -> Verify Mobile Mode [Responsive Mode] -> Click Update [Update / Publish].",
        };
      }

      return { action: "finish", summary: "Captured comprehensive Elementor visual page builder workflow" };
    }

    if (!state.url.includes("edit.php?post_type=page") && !state.url.includes("post-new.php?post_type=page")) {
      const pagesMenu = state.menuItems.find((m) => m.text.toLowerCase().includes("page"));
      const targetUrl = pagesMenu ? pagesMenu.href : new URL("wp-admin/edit.php?post_type=page", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: targetUrl,
        description: "Navigate to All Pages",
      };
    }

    if (screenshotCount === 0) {
      return {
        action: "screenshot",
        stepName: "1. All Pages Directory & Edit with Elementor",
        caption: "Hover on designated page you wish to update (a) -> Click Edit with Elementor / Editor (b) -> Or click Add New Page (c).",
        highlightSelectors: [
          ".wp-list-table tbody tr:first-child .row-title",
          ".wp-list-table tbody tr:first-child .edit, .wp-list-table tbody tr:first-child a[href*='action=elementor']",
          ".page-title-action",
        ],
        instruction: "Go to Pages -> All Pages -> Hover on designated page (a) -> Click Edit with Elementor (b).",
      };
    }

    if (screenshotCount === 1) {
      const addPageUrl = new URL("wp-admin/post-new.php?post_type=page", siteBaseUrl).toString();
      return {
        action: "navigate",
        url: addPageUrl,
        description: "Navigate to Add New Page",
      };
    }

    if (screenshotCount === 2) {
      return {
        action: "screenshot",
        stepName: "2. Page Document Settings & Launch Elementor",
        caption: "Enter page title (a) -> Click Edit with Elementor button (b) -> Click Publish / Update (c).",
        highlightSelectors: ["#title, .editor-post-title", "#elementor-switch-mode-button, .elementor-editor-button", "#publish"],
        instruction: "Enter page title (a) -> Launch visual editor (b) -> Click Update to save changes (c).",
      };
    }

    return { action: "finish", summary: "Captured page editing and visual builder workflow" };
  }

  // ==========================================
  // 6. DEFAULT GENERAL HANDBOOK FLOW
  // ==========================================
  if (screenshotCount === 0) {
    return {
      action: "screenshot",
      stepName: "1. Main Dashboard Overview",
      caption: "Main administrative dashboard and navigation sidebar (a) to manage all website content.",
      highlightSelectors: ["#adminmenu"],
      instruction: "Log in to WordPress dashboard -> Use left navigation sidebar (a) to access pages, media, and settings.",
    };
  }

  if (screenshotCount === 1) {
    const pagesMenu = state.menuItems.find((m) => m.text.toLowerCase().includes("page"));
    const targetUrl = pagesMenu ? pagesMenu.href : new URL("wp-admin/edit.php?post_type=page", siteBaseUrl).toString();
    return {
      action: "navigate",
      url: targetUrl,
      description: "Navigate to All Pages",
    };
  }

  if (screenshotCount === 2) {
    return {
      action: "screenshot",
      stepName: "2. Page Management & Visual Editing",
      caption: "Hover designated page (a) -> Click Edit with Elementor / Editor (b) -> Click Update to save (c).",
      highlightSelectors: [".wp-list-table", ".page-title-action"],
      instruction: "Go to Pages -> All Pages -> Hover on designated page (a) -> Click Edit with Elementor (b).",
    };
  }

  return { action: "finish", summary: "Completed requested client handbook steps" };
}

export interface AiScreenControl {
  label: string;
  selector: string;
  whatItIs: string;
  whenToUse: string;
  howToUse: string[];
  proTip?: string;
}

export interface AiScreenAnalysisResult {
  screenPurpose: string;
  controls: AiScreenControl[];
}

/**
 * Autonomous AI Screen Analyzer: Asks Groq GPT-OSS 120B to analyze the live page,
 * identify key interactive controls, and generate plain-language micro-instructions.
 */
export async function analyzeLiveScreenWithAi(
  state: PageInteractiveState,
  context: { siteUrl: string; detectedComponents?: string[] },
  planStepTitle?: string,
): Promise<AiScreenAnalysisResult> {
  const config = detectLlmConfig();
  if (config && config.apiKey) {
    try {
      const systemPrompt = `You are a Senior Documentation Architect and Lead Web Designer at Shinjiru Technology.
Playwright has navigated to a WordPress admin screen for ${context.siteUrl}.
Your job is to:
1. Explain what this screen does in plain, professional English for a non-technical client.
2. Identify the 2 to 4 most critical interactive controls (e.g. Add New button, Search filter, Categories selector, Table directory, Save button, Media uploader).
3. For EACH control, provide:
   - "label": Clear title (e.g. "Add New Page", "Filter by Category", "Specifications Panel", "Save Menu")
   - "selector": Best CSS selector from the visible buttons/tabs/fields or standard WordPress selectors
   - "whatItIs": Plain English explanation of what this control is
   - "whenToUse": Real-world business scenario when the client needs to click it
   - "howToUse": Array of 2-4 exact numbered step-by-step instructions
   - "proTip": Helpful tip or safety rule

Return ONLY a valid JSON object matching:
{
  "screenPurpose": "<1-2 sentence purpose>",
  "controls": [
    {
      "label": "<control title>",
      "selector": "<css_selector>",
      "whatItIs": "<description>",
      "whenToUse": "<scenario>",
      "howToUse": ["1. ...", "2. ..."],
      "proTip": "<tip>"
    }
  ]
}`;

      const userPrompt = `CURRENT SCREEN:
- URL: ${state.url}
- Title: ${state.title}
- Target Goal: ${planStepTitle || state.title}
- Detected Buttons: ${JSON.stringify(state.buttons.slice(0, 10))}
- Detected Tabs: ${JSON.stringify(state.tabs.slice(0, 8))}
- Detected Headings: ${JSON.stringify(state.headings.slice(0, 5))}
- Table Rows / Items: ${JSON.stringify(state.tableRows.slice(0, 5))}
- Detected Plugins: ${JSON.stringify(context.detectedComponents || [])}

Analyze this screen and return the JSON object with the key controls.`;

      const response = await callLlm(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        { temperature: 0.1, jsonMode: true }
      );

      const parsed = extractJson<AiScreenAnalysisResult>(response);
      if (parsed && Array.isArray(parsed.controls) && parsed.controls.length > 0) {
        return parsed;
      }
    } catch (err) {
      console.warn("Live AI screen analysis failed, using heuristic fallback:", err);
    }
  }

  // Fallback heuristic controls
  return {
    screenPurpose: `Administrative workspace for managing ${state.title || "website content"}.`,
    controls: state.buttons.slice(0, 3).map((btn, idx) => ({
      label: btn.text || `Action ${idx + 1}`,
      selector: btn.selector,
      whatItIs: `Primary interactive control for ${btn.text || "this section"}.`,
      whenToUse: `When managing ${btn.text || "content"} on this screen.`,
      howToUse: [
        `Locate the highlighted area labeled **${btn.text || "Action"}**.`,
        `Click to perform the required action.`,
        `Verify changes before saving.`,
      ],
      proTip: "Always review your changes in Preview mode before publishing live.",
    })),
  };
}


export interface PlanHighlightPreference {
  highlightSelectors: string[];
  labels?: string[];
  preferPlanHighlights?: boolean;
}

/**
 * Decides whether a step uses its own curated highlight selectors/labels or
 * AI-guessed controls. Elementor steps and steps flagged with
 * preferPlanHighlights always use the plan (e.g. the dashboard, where the
 * sidebar + toolbar matter more than whatever the AI happens to notice,
 * like a Quick Draft Save button); everything else prefers AI controls when
 * the analyzer found any, falling back to the plan.
 */
export function pickHighlightCandidates(
  step: PlanHighlightPreference,
  options: { isElementorStep: boolean; aiControls?: Array<{ selector: string; label: string }> },
): { selectors: string[]; labels?: string[] } {
  const usePlan =
    options.isElementorStep ||
    step.preferPlanHighlights === true ||
    !options.aiControls ||
    options.aiControls.length === 0;
  if (usePlan) {
    return { selectors: step.highlightSelectors, labels: step.labels };
  }
  const controls = options.aiControls || [];
  return {
    selectors: controls.map((c) => c.selector),
    labels: controls.map((c) => c.label),
  };
}
