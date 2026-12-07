import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { marked } from "marked";
import { getArtifactBytes } from "../scans/object-store";
import type { ScanSnapshot } from "../scans/types";
import {
  cleanDisplayGuidebookMarkdown,
  cleanPublicWebsiteUrl,
} from "../scans/display-helpers";
import { applyHiddenChapters } from "../scans/chapter-visibility";

const A4_CONTENT_HEIGHT_PX = 986;
const MAX_EMBEDDED_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 220 * 1024 * 1024;
// ~200 DPI ceiling for large near-full-width figures (1360×945 preserves 1.44:1 UI text razor-sharp).
const MAX_FIGURE_IMAGE_WIDTH = 1360;
const MAX_FIGURE_IMAGE_HEIGHT = 945;
const FIGURE_JPEG_QUALITY = 0.85;
export const GUIDEBOOK_PDF_TEMPLATE_VERSION = "v17";
export type GuidebookHtmlMode = "pdf" | "preview";

let cachedJostFontCss: Promise<string> | undefined;

const JOST_FONT_FACES = [
  { file: "jost-latin-400-normal.woff2", weight: 400, style: "normal" },
  { file: "jost-latin-500-normal.woff2", weight: 500, style: "normal" },
  { file: "jost-latin-600-normal.woff2", weight: 600, style: "normal" },
  { file: "jost-latin-400-italic.woff2", weight: 400, style: "italic" },
] as const;

function buildPreviewJostFontCss(): string {
  return JOST_FONT_FACES.map(
    ({ file, weight, style }) =>
      `@font-face { font-family: "Jost"; font-style: ${style}; font-weight: ${weight}; font-display: block; src: url("/brand/fonts/${file}") format("woff2"); }`,
  ).join("\n");
}

async function loadJostFontCss(): Promise<string> {
  if (!cachedJostFontCss) {
    cachedJostFontCss = (async () => {
      try {
        const fontDir = path.join(process.cwd(), "public", "brand", "fonts");
        const rules = await Promise.all(JOST_FONT_FACES.map(async ({ file, weight, style }) => {
          const bytes = await readFile(path.join(fontDir, file));
          return `@font-face { font-family: "Jost"; font-style: ${style}; font-weight: ${weight}; font-display: block; src: url("data:font/woff2;base64,${bytes.toString("base64")}") format("woff2"); }`;
        }));
        return rules.join("\n");
      } catch {
        return "";
      }
    })();
  }
  return cachedJostFontCss;
}

async function launchPdfBrowser() {
  const options = { headless: true as const, args: ["--no-sandbox", "--disable-dev-shm-usage"] };
  try {
    return await chromium.launch(options);
  } catch (primaryError) {
    if (process.platform !== "win32") throw primaryError;
    const installedChrome = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
    try {
      await access(installedChrome);
      return await chromium.launch({ ...options, executablePath: installedChrome });
    } catch {
      throw primaryError;
    }
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function safeFileName(value: string): string {
  return value.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "guidebook";
}

export function screenshotKeyFromUrl(url: string): string | undefined {
  try {
    const decoded = decodeURIComponent(url);
    // Guide markdown can contain a same-origin API path followed by the full
    // storage key (`.../screens/scans/<id>/screens/step.png`). The browser
    // route tolerates that nested form, but MinIO needs only the final key.
    const start = decoded.lastIndexOf("scans/");
    if (start < 0) return undefined;
    const key = decoded.slice(start).split(/[?#)\s]/, 1)[0];
    return /^scans\/[^/]+\/screens\/[^/]+\.(?:png|jpe?g|webp)$/i.test(key) ? key : undefined;
  } catch {
    return undefined;
  }
}

function stripGeneratedFrontMatter(markdown: string): string {
  const chapterStart = markdown.search(/^##\s+1(?:\.|\s)/m);
  return chapterStart >= 0 ? markdown.slice(chapterStart) : markdown;
}

export function cleanInstructionMarkdown(markdown: string): string {
  return cleanDisplayGuidebookMarkdown(markdown)
    // Decorative emoji in generated headings force Chromium to switch to an
    // emoji font. Keep the wording, but let the document's typeface and visual
    // system provide the emphasis consistently.
    .replace(/^(#{2,4}\s+)(?:[\p{Extended_Pictographic}\uFE0F\u200D]+\s*)+/gmu, "$1")
    .replace(/^(#{2,4}\s+[^\n]*[A-Za-z])\(/gm, "$1 (")
    .replace(/\n{3,}/g, "\n\n");
}

async function embedScreenshots(snapshot: ScanSnapshot, markdown: string): Promise<string> {
  const keys = new Set<string>();
  for (const screen of snapshot.screens) {
    for (const candidate of [
      screen.screenshotUrl,
      screen.fullPageScreenshotUrl,
      screen.metadata.screenshotKey,
      screen.metadata.fullPageKey,
    ]) {
      const resolved = typeof candidate === "string" && candidate.includes("/") ? screenshotKeyFromUrl(candidate) || candidate : candidate;
      if (typeof resolved === "string" && resolved.startsWith(`scans/${snapshot.id}/screens/`) && /\.(png|jpe?g|webp)$/i.test(resolved)) keys.add(resolved);
    }
  }
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const key = screenshotKeyFromUrl(match[1]);
    if (key?.startsWith(`scans/${snapshot.id}/screens/`)) keys.add(key);
  }

  const dataUrls = new Map<string, string>();
  let totalBytes = 0;
  await Promise.all(Array.from(keys).slice(0, 250).map(async (key) => {
    try {
      const artifact = await getArtifactBytes(key);
      if (artifact.bytes.byteLength > MAX_EMBEDDED_IMAGE_BYTES) return;
      totalBytes += artifact.bytes.byteLength;
      if (totalBytes > MAX_TOTAL_IMAGE_BYTES) return;
      const type = artifact.contentType || (key.endsWith(".webp") ? "image/webp" : key.match(/\.jpe?g$/i) ? "image/jpeg" : "image/png");
      dataUrls.set(key, `data:${type};base64,${artifact.bytes.toString("base64")}`);
    } catch {
      // Missing evidence remains a written instruction instead of aborting the whole book.
    }
  }));

  return markdown.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (original, alt: string, url: string) => {
    if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(url) && url.length <= MAX_EMBEDDED_IMAGE_BYTES * 1.4) return original;
    const key = screenshotKeyFromUrl(url);
    if (!key) return `> Screenshot unavailable: ${alt || "Follow the written instruction above."}`;
    const dataUrl = dataUrls.get(key);
    return dataUrl ? `![${alt}](${dataUrl})` : `> Screenshot unavailable: ${alt || "Follow the written instruction above."}`;
  });
}

function resolvePreviewScreenshots(snapshot: ScanSnapshot, markdown: string): string {
  return markdown.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (original, alt: string, url: string) => {
    if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(url) && url.length <= MAX_EMBEDDED_IMAGE_BYTES * 1.4) return original;
    const key = screenshotKeyFromUrl(url);
    if (!key || !key.startsWith(`scans/${snapshot.id}/screens/`)) {
      return `> Screenshot unavailable: ${alt || "Follow the written instruction above."}`;
    }
    return `![${alt}](/api/scans/${encodeURIComponent(snapshot.id)}/screens/${key})`;
  });
}

function renderMarkdown(
  markdown: string,
  options?: { allowPreviewScanId?: string },
): { html: string; chapters: Array<{ id: string; title: string }> } {
  const previewScreenPrefix = options?.allowPreviewScanId
    ? `/api/scans/${encodeURIComponent(options.allowPreviewScanId)}/screens/`
    : null;
  const renderer = new marked.Renderer();
  renderer.html = () => "";
  renderer.link = ({ href, title, tokens }) => {
    const text = renderer.parser.parseInline(tokens);
    const safeHref = href.startsWith("#") || /^https?:\/\//i.test(href) ? escapeHtml(href) : "#";
    const safeTitle = title ? ` title="${escapeHtml(title)}"` : "";
    return `<a href="${safeHref}"${safeTitle}>${text}</a>`;
  };
  renderer.image = ({ href, text }) => {
    const isDataImage = /^data:image\/(?:png|jpeg|webp);base64,/i.test(href);
    const isAllowedPreviewImage = Boolean(previewScreenPrefix && href.startsWith(previewScreenPrefix));
    if (!isDataImage && !isAllowedPreviewImage) {
      return `<p class="missing-figure">Screenshot unavailable: ${escapeHtml(text || "Follow the written instruction above.")}</p>`;
    }
    const eagerAttrs = previewScreenPrefix ? ' loading="eager" decoding="sync"' : "";
    return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text || "Guidebook screenshot")}"${eagerAttrs}>`;
  };

  let chapterIndex = 0;
  const chapters: Array<{ id: string; title: string }> = [];
  const raw = marked.parse(cleanInstructionMarkdown(markdown), { async: false, renderer }) as string;
  const withNumberedActions = raw.replace(/<ol>([\s\S]*?)<\/ol>/gi, (_list, items: string) => {
    let actionIndex = 0;
    return `<ol>${items.replace(/<li>/gi, () => `<li><span class="action-index">${++actionIndex}</span>`)}</ol>`;
  });
  const withFigureCaptions = withNumberedActions.replace(
    /<p><em>(Figure\s+[^<]+)<\/em><\/p>/gi,
    (_paragraph, caption: string) => `<p class="figure-caption"><em>${caption}</em></p>`,
  );
  // Treat every screenshot and its caption as one print unit. This prevents a
  // figure from being orphaned at the foot of a page or a caption appearing on
  // the following page.
  const withBoundFigures = withFigureCaptions.replace(
    /<p>(<img\b[^>]*>)<\/p>\s*<p class="figure-caption">([\s\S]*?)<\/p>/gi,
    (_figure, image: string, caption: string) => `<figure><div class="figure-frame">${image}</div><figcaption>${caption}</figcaption></figure>`,
  );
  const withTipCallouts = withBoundFigures.replace(
    /<p><em>\s*Tip:\s*([\s\S]*?)<\/em><\/p>/gi,
    (_paragraph, copy: string) => `<aside class="tip-callout"><strong>Tip</strong><p>${copy}</p></aside>`,
  );
  const withChapters = withTipCallouts.replace(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/g, (_heading, content: string) => {
    chapterIndex += 1;
    const id = `chapter-${chapterIndex}`;
    const title = content.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
    chapters.push({ id, title });
    const numberedChapter = content.match(/^(\d+)\.\s+([\s\S]+)$/);
    return numberedChapter
      ? `<h2 id="${id}" class="chapter-heading chapter-heading--numbered"><span class="chapter-number">${numberedChapter[1]}</span><span class="chapter-title"><span class="outline-space">&nbsp;</span>${numberedChapter[2]}</span></h2>`
      : `<h2 id="${id}" class="chapter-heading">${content}</h2>`;
  });
  const withTasks = withChapters
    .split(/(?=<h[23]\b)/g)
    .map((section) => {
      if (!section.startsWith("<h3")) return section;
      const headingMatch = section.match(/^<h3([^>]*)>([\s\S]*?)<\/h3>/);
      if (!headingMatch) return section;
      const [heading, attributes, headingContent] = headingMatch;
      const numberedHeading = headingContent.match(/^(\d+(?:\.\d+)+)\s+([\s\S]+)$/);
      const structuredHeading = numberedHeading
        ? `<h3${attributes} class="task-heading task-heading--numbered"><span class="task-code">${numberedHeading[1]}</span><span class="task-title"><span class="outline-space">&nbsp;</span>${numberedHeading[2]}</span></h3>`
        : `<h3${attributes} class="task-heading task-heading--editorial">${headingContent}</h3>`;
      const body = section.slice(heading.length);
      const isVisual = /<figure\b|<img\b|missing-figure/.test(body);
      const hasSteps = /<ol\b/.test(body);
      const visualKind = isVisual ? " instruction-task--visual" : "";
      const editorialKind = numberedHeading ? "" : " instruction-task--editorial";
      const stepsKind = isVisual && hasSteps ? " instruction-task--steps" : "";
      const kind = `${visualKind}${editorialKind}${stepsKind}`;
      // Keep only the heading, step instructions, and figure inside the
      // indivisible visual task block; let trailing chapter-closing prose flow
      // naturally so preceding single-task pages aren't left half-empty.
      if (isVisual) {
        const lastFigureEnd = body.lastIndexOf("</figure>");
        if (lastFigureEnd >= 0) {
          const coreBody = body.slice(0, lastFigureEnd + "</figure>".length);
          const trailingBody = body.slice(lastFigureEnd + "</figure>".length).trim();
          if (trailingBody) {
            return `<section class="instruction-task${kind}">${structuredHeading}<div class="instruction-body">${coreBody}</div></section><div class="chapter-notes">${trailingBody}</div>`;
          }
        }
      }
      return `<section class="instruction-task${kind}">${structuredHeading}<div class="instruction-body">${body}</div></section>`;
    })
    .join("");
  // Every chapter receives the same header frame. Only an immediately
  // following paragraph belongs to that frame; an H3 editorial section must
  // remain a separate block with its own breathing room.
  let introCount = 0;
  const withIntros = withTasks.replace(
    /(<h2\b[^>]*>[\s\S]*?<\/h2>)(?:\s*(<p>[\s\S]*?<\/p>))?/g,
    (_match, heading: string, lead: string | undefined) => {
      introCount += 1;
      const modifier = introCount === 1 ? " chapter-intro--first" : "";
      return `<header class="chapter-intro${modifier}">${heading}${lead || ""}</header>`;
    },
  );
  // Pair each chapter header with its opening visual task (or opening callout/
  // paragraph) inside an indivisible lead unit. Chapters flow naturally onto
  // partially used pages instead of creating blank pages, while chapter headers
  // can never strand alone at the bottom of a page.
  const withVisualChapterLeads = withIntros.replace(
    /(<header class="chapter-intro(?:\s+chapter-intro--first)?">(?:(?!<\/header>)[\s\S])*<\/header>)(\s*(?:<blockquote>(?:(?!<\/blockquote>)[\s\S])*<\/blockquote>\s*)?<section class="instruction-task instruction-task--visual[^"]*">(?:(?!<\/section>)[\s\S])*<\/section>)/g,
    (_match, intro: string, firstTask: string) => `<div class="chapter-lead">${intro}${firstTask}</div>`,
  );
  const withProseChapterLeads = withVisualChapterLeads.replace(
    /(?<!<div class="chapter-lead">)(<header class="chapter-intro(?:\s+chapter-intro--first)?">(?:(?!<\/header>)[\s\S])*<\/header>)(\s*(?:<blockquote>(?:(?!<\/blockquote>)[\s\S])*<\/blockquote>\s*)?(?:(?:<p>(?:(?!<\/p>)[\s\S])*<\/p>\s*){1,3}|<section class="instruction-task instruction-task--editorial">(?:(?!<\/section>)[\s\S])*<\/section>))/g,
    (_match, intro: string, firstBlock: string) => `<div class="chapter-lead chapter-lead--prose">${intro}${firstBlock}</div>`,
  );
  // Keep bold/colon lead-in labels (e.g. "Do's and don'ts.") glued to their
  // immediately following list so a list never splits its first bullet at the
  // foot of a page.
  const withListGroups = withProseChapterLeads.replace(
    /(<p>(?:<strong>[^<]{2,80}<\/strong>|[^<]{2,90}:)<\/p>)\s*(<(?:ul|ol)>[\s\S]*?<\/(?:ul|ol)>)/g,
    (_match, lead: string, list: string) => `<div class="list-group">${lead}${list}</div>`,
  );
  let keepIndex = 0;
  const html = withListGroups.replace(
    /<(section|div)\s+class="(instruction-task[^"]*|chapter-lead[^"]*|list-group)"/g,
    (_match, tag: string, cls: string) => `<${tag} data-keep-id="k${++keepIndex}" class="${cls}"`,
  );
  return { html, chapters };
}

function buildPreviewHeadExtras(nonceAttr: string): string {
  return `<script${nonceAttr}>(function(){try{var t=window.parent&&window.parent!==window&&window.parent.document&&window.parent.document.documentElement.dataset.theme;if(t!=="dark"&&t!=="light")t=window.localStorage.getItem("guidebook-theme");document.documentElement.dataset.previewTheme=t==="dark"?"dark":"light";}catch(e){document.documentElement.dataset.previewTheme="light";}})();</script>
<style data-pagedjs-ignore>
html[data-preview-theme="light"] {
  --desk-bg: #ece9e2;
  --sheet-border: rgba(25, 23, 21, 0.08);
  --sheet-shadow: 0 20px 48px -20px rgba(20, 18, 16, 0.16), 0 2px 10px -2px rgba(20, 18, 16, 0.05);
}
html[data-preview-theme="dark"] {
  --desk-bg: #0d0d10;
  --sheet-border: rgba(255, 255, 255, 0.08);
  --sheet-shadow: 0 28px 64px -18px rgba(0, 0, 0, 0.72), 0 4px 16px rgba(0, 0, 0, 0.4);
}
html, body {
  margin: 0 !important;
  padding: 0 !important;
  background: var(--desk-bg, #ece9e2) !important;
  overflow: hidden !important;
  transition: background-color 180ms ease;
}
#preview-source {
  position: absolute;
  left: -99999px;
  top: 0;
  width: 210mm;
  visibility: hidden;
  pointer-events: none;
}
#preview-stage {
  display: flex;
  justify-content: center;
  width: 100%;
  padding: 36px 24px 12px;
  opacity: 0;
  transition: opacity 180ms ease;
}
#preview-stage.is-ready {
  opacity: 1;
}
#preview-stage .pagedjs_pages {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 32px;
  width: auto !important;
  margin: 0 auto;
  transform-origin: top center;
}
#preview-stage .pagedjs_page {
  background: #ffffff !important;
  border: 1px solid var(--sheet-border);
  border-radius: 6px;
  box-shadow: var(--sheet-shadow);
  overflow: hidden;
  flex: none;
  margin: 0 !important;
}
#preview-stage .toc a {
  cursor: pointer;
  border-radius: 2mm;
  transition: background-color 140ms ease;
}
#preview-stage .toc a:hover {
  background: rgba(201, 0, 25, 0.05);
}
#preview-stage .toc a:hover .toc-label {
  color: #c90019;
}
@media (max-width: 720px) {
  #preview-stage {
    padding: 20px 12px 8px;
  }
  #preview-stage .pagedjs_pages {
    gap: 20px;
  }
}
</style>`;
}

function buildPreviewBootstrapScript(nonceAttr: string): string {
  return `<script${nonceAttr}>window.PagedConfig = { auto: false };</script>
<script src="/api/assets/pagedjs?v=0.4.3"${nonceAttr}></script>
<script${nonceAttr}>(function(){
  var origin = window.location.origin;
  function post(payload) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, origin);
    }
  }
  window.addEventListener("message", function(event) {
    if (event.origin !== origin || !event.data || typeof event.data !== "object") return;
    if (event.data.type === "guidebook-preview:theme" && (event.data.theme === "light" || event.data.theme === "dark")) {
      document.documentElement.dataset.previewTheme = event.data.theme;
    }
  });

  function waitForImages(root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll("img"));
    if (!imgs.length) return Promise.resolve();
    var allLoaded = Promise.all(imgs.map(function(img) {
      if (img.complete) {
        return typeof img.decode === "function" ? img.decode().catch(function(){}) : Promise.resolve();
      }
      return new Promise(function(resolve) {
        var done = function() {
          img.removeEventListener("load", done);
          img.removeEventListener("error", done);
          resolve();
        };
        img.addEventListener("load", done);
        img.addEventListener("error", done);
      });
    }));
    var cap = new Promise(function(resolve) { setTimeout(resolve, 10000); });
    return Promise.race([allLoaded, cap]);
  }

  function findBadKeepIds(stage) {
    var flagged = [];
    var renderedPages = Array.prototype.slice.call(stage.querySelectorAll(".pagedjs_page"));
    renderedPages.forEach(function(renderedPage, index) {
      if (index < 2) return;
      var area = renderedPage.querySelector(".pagedjs_area");
      if (!area) return;
      var areaRect = area.getBoundingClientRect();
      if (areaRect.height < 100) return;
      var blocks = Array.prototype.slice.call(area.querySelectorAll("[data-keep-id]"));
      for (var i = 0; i < blocks.length; i += 1) {
        var el = blocks[i];
        var id = el.getAttribute("data-keep-id");
        if (!id || el.hasAttribute("data-split-from")) continue;
        var parentKeep = el.parentElement && el.parentElement.closest ? el.parentElement.closest("[data-keep-id]") : null;
        if (parentKeep && flagged.indexOf(parentKeep.getAttribute("data-keep-id") || "") >= 0) continue;
        var rect = el.getBoundingClientRect();
        var offsetFromTop = rect.top - areaRect.top;
        if (offsetFromTop <= 28) continue;
        var orphanedLead = el.classList.contains("chapter-lead") && !el.querySelector(".instruction-task, table, ul, ol");
        var isSplit = el.hasAttribute("data-split-to") || orphanedLead || stage.querySelectorAll('.pagedjs_page [data-keep-id="' + id + '"]').length > 1;
        var startsAtBottom = offsetFromTop > areaRect.height * 0.72;
        if (isSplit || startsAtBottom) {
          flagged.push(id);
          break;
        }
      }
    });
    return flagged;
  }

  function finalizePages(stage) {
    var splitTables = Array.prototype.slice.call(stage.querySelectorAll(".pagedjs_page table[data-split-from]"));
    splitTables.forEach(function(splitTable, idx) {
      if (splitTable.querySelector("thead")) return;
      var ref = splitTable.getAttribute("data-split-from");
      var originTable = ref ? stage.querySelector('.pagedjs_page table[data-ref="' + ref + '"]') : null;
      var thead = originTable ? originTable.querySelector("thead") : null;
      if (!thead) return;
      splitTable.prepend(thead.cloneNode(true));
      var pageArea = splitTable.closest ? splitTable.closest(".pagedjs_area") : null;
      var myRef = splitTable.getAttribute("data-ref");
      var nextTable = null;
      for (var j = idx + 1; j < splitTables.length; j += 1) {
        var from = splitTables[j].getAttribute("data-split-from");
        if (from === ref || (myRef && from === myRef)) {
          nextTable = splitTables[j];
          break;
        }
      }
      var tbody = splitTable.querySelector("tbody");
      var nextTbody = nextTable ? nextTable.querySelector("tbody") : null;
      function pageHasOverflow(area) {
        var areaRect = area.getBoundingClientRect();
        var nodes = area.querySelectorAll("tr, p, blockquote, aside, li, figure");
        for (var k = 0; k < nodes.length; k += 1) {
          var rect = nodes[k].getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && (rect.bottom > areaRect.bottom + 0.5 || rect.right > areaRect.right + 0.5)) {
            return true;
          }
        }
        return false;
      }
      if (pageArea && tbody && nextTbody) {
        var guard = 0;
        while (guard < 4 && tbody.lastElementChild && pageHasOverflow(pageArea)) {
          nextTbody.prepend(tbody.lastElementChild);
          guard += 1;
        }
      }
      if (pageArea && pageHasOverflow(pageArea)) {
        var cloned = splitTable.querySelector("thead");
        if (cloned) cloned.remove();
      }
    });

    var renderedPages = Array.prototype.slice.call(stage.querySelectorAll(".pagedjs_page"));
    var chapterPages = {};
    renderedPages.forEach(function(renderedPage, index) {
      var headings = renderedPage.querySelectorAll("[id^='chapter-']");
      for (var h = 0; h < headings.length; h += 1) {
        chapterPages[headings[h].id] = index + 1;
      }
      if (index >= 1) {
        var pageLabel = document.createElement("span");
        pageLabel.className = "pdf-page-number";
        pageLabel.textContent = String(index + 1);
        renderedPage.appendChild(pageLabel);
      }
      if (index >= 2) {
        var runningHeader = document.createElement("div");
        runningHeader.className = "pdf-running-header";
        runningHeader.innerHTML = "<span>WordPress website manual</span><span>Shinjiru</span>";
        renderedPage.appendChild(runningHeader);
      }
    });

    var tocLinks = stage.querySelectorAll(".pagedjs_page .toc a[href^='#chapter-']");
    for (var t = 0; t < tocLinks.length; t += 1) {
      var link = tocLinks[t];
      var targetId = (link.getAttribute("href") || "").slice(1);
      var pageNumber = chapterPages[targetId];
      if (pageNumber) {
        link.classList.add("resolved");
        var numEl = document.createElement("span");
        numEl.className = "toc-page";
        numEl.textContent = String(pageNumber);
        link.appendChild(numEl);
      }
      link.addEventListener("click", (function(id) {
        return function(ev) {
          ev.preventDefault();
          var target = stage.querySelector('[id="' + id + '"]');
          if (!target) return;
          var rect = target.getBoundingClientRect();
          post({ type: "guidebook-preview:scrollTo", offsetY: Math.max(0, rect.top - 24) });
        };
      })(targetId));
    }

    var extLinks = stage.querySelectorAll('a[href^="http://"], a[href^="https://"]');
    for (var e = 0; e < extLinks.length; e += 1) {
      extLinks[e].setAttribute("target", "_blank");
      extLinks[e].setAttribute("rel", "noopener noreferrer");
    }

    return renderedPages.length;
  }

  function syncLayout(stage, eventType, pageCount) {
    var pagesEl = stage.querySelector(".pagedjs_pages");
    var firstPage = stage.querySelector(".pagedjs_page");
    if (!pagesEl || !firstPage) return;
    pagesEl.style.transform = "";
    stage.style.height = "";
    var style = window.getComputedStyle(stage);
    var padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    var padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    var availWidth = Math.max(260, window.innerWidth - padX);
    var pageWidth = firstPage.offsetWidth || 794;
    var naturalHeight = pagesEl.scrollHeight;
    var totalHeight;
    if (availWidth < pageWidth) {
      var scale = availWidth / pageWidth;
      pagesEl.style.transform = "scale(" + scale.toFixed(4) + ")";
      totalHeight = Math.ceil(naturalHeight * scale + padY);
      stage.style.height = totalHeight + "px";
    } else {
      totalHeight = Math.ceil(naturalHeight + padY);
    }
    post({ type: eventType, height: totalHeight, pages: pageCount });
  }

  async function run() {
    var sourceEl = document.getElementById("preview-source");
    var stage = document.getElementById("preview-stage");
    var baseStyleEl = document.getElementById("guidebook-print-css");
    if (!sourceEl || !stage || !baseStyleEl) return;
    var baseCss = baseStyleEl.textContent || "";
    var PreviewerCtor = (window.Paged && window.Paged.Previewer) || (window.PagedPolyfill && window.PagedPolyfill.constructor);
    if (!PreviewerCtor) throw new Error("Paged.js failed to load");

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await waitForImages(sourceEl);

    var sourceHtml = sourceEl.innerHTML;
    sourceEl.remove();
    baseStyleEl.remove();

    var forcedBreakIds = [];
    var MAX_PASSES = 4;
    for (var pass = 0; pass < MAX_PASSES; pass += 1) {
      var oldInserted = document.querySelectorAll("style[data-pagedjs-inserted-styles]");
      for (var s = 0; s < oldInserted.length; s += 1) oldInserted[s].remove();
      stage.innerHTML = "";
      var breakCss = forcedBreakIds.map(function(id) {
        return '[data-keep-id="' + id + '"] { break-before: page !important; page-break-before: always !important; }';
      }).join("\\n");
      var combinedCss = breakCss ? baseCss + "\\n" + breakCss : baseCss;
      var tpl = document.createElement("template");
      tpl.innerHTML = sourceHtml;
      var sheetMap = {};
      sheetMap[window.location.href] = combinedCss;
      var previewer = new PreviewerCtor();
      await previewer.preview(tpl.content, [sheetMap], stage);
      var badIds = findBadKeepIds(stage);
      var newlyFlagged = badIds.filter(function(id) { return forcedBreakIds.indexOf(id) === -1; });
      if (!newlyFlagged.length) break;
      forcedBreakIds = forcedBreakIds.concat(newlyFlagged);
    }

    var pageCount = finalizePages(stage);
    stage.classList.add("is-ready");
    syncLayout(stage, "guidebook-preview:ready", pageCount);

    var resizeTimer = null;
    window.addEventListener("resize", function() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function() {
        syncLayout(stage, "guidebook-preview:resize", pageCount);
      }, 80);
    });
  }

  run().catch(function(err) {
    post({ type: "guidebook-preview:error", message: err && err.message ? err.message : String(err) });
  });
})();</script>`;
}

export async function buildGuidebookHtml(
  snapshot: ScanSnapshot,
  options?: { mode?: GuidebookHtmlMode; scriptNonce?: string },
): Promise<string> {
  if (!snapshot.guidebook?.markdown) throw new Error("Guidebook content is unavailable");
  const mode: GuidebookHtmlMode = options?.mode ?? "pdf";
  const isPreview = mode === "preview";
  const nonceAttr = options?.scriptNonce ? ` nonce="${escapeHtml(options.scriptNonce)}"` : "";
  const siteName = new URL(snapshot.siteUrl).hostname.replace(/^www\./, "");
  const publicWebsite = cleanPublicWebsiteUrl(snapshot.siteUrl);
  const strippedMarkdown = applyHiddenChapters(
    stripGeneratedFrontMatter(snapshot.guidebook.markdown),
    snapshot.limits?.hiddenChapters,
  );
  const markdown = isPreview
    ? resolvePreviewScreenshots(snapshot, strippedMarkdown)
    : await embedScreenshots(snapshot, strippedMarkdown);
  const rendered = renderMarkdown(markdown, isPreview ? { allowPreviewScanId: snapshot.id } : undefined);
  const [logo, jostFontCss] = isPreview
    ? ["/brand/shinjiru-logo.png", buildPreviewJostFontCss()]
    : await Promise.all([
        readFile(path.join(process.cwd(), "public", "brand", "shinjiru-logo.png")).then(
          (bytes) => `data:image/png;base64,${bytes.toString("base64")}`,
        ),
        loadJostFontCss(),
      ]);
  const completedAt = new Date(snapshot.completedAt || snapshot.createdAt);
  const date = new Intl.DateTimeFormat("en-MY", { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kuala_Lumpur" }).format(completedAt);
  const toc = rendered.chapters.map((chapter, index) => {
    const numbered = chapter.title.match(/^(\d+)\.\s+([\s\S]+)$/);
    const badge = numbered ? numbered[1].padStart(2, "0") : String(index + 1).padStart(2, "0");
    const label = numbered ? numbered[2] : chapter.title;
    return `<li><a href="#${chapter.id}"><span class="toc-num">${escapeHtml(badge)}</span><span class="toc-label">${escapeHtml(label)}</span></a></li>`;
  }).join("");

  const documentBody = `<section class="front">
  <div class="front-top"><img class="brand" src="${logo}" alt="Shinjiru"><span class="front-brand-note">Client Operations Guide</span></div>
  <div class="front-main"><span class="front-kicker">Website Guidebook</span><div class="front-divider"></div><h1>WordPress<span class="outline-space">&nbsp;</span><br>Website Manual</h1><p class="front-lead">A practical, step-by-step operations manual for managing ${escapeHtml(siteName)}.</p></div>
  <div class="front-footer">
    <div class="front-meta-card">
      <dl class="meta"><div class="meta-wide"><dt>Website</dt><dd>${escapeHtml(publicWebsite)}</dd></div><div><dt>Prepared by</dt><dd>Shinjiru Technology Sdn Bhd</dd></div><div><dt>Updated</dt><dd>${escapeHtml(date)}</dd></div><div><dt>Scope</dt><dd>${rendered.chapters.length} Chapters</dd></div></dl>
    </div>
  </div>
</section>
<nav class="toc" role="doc-toc"><div class="toc-head"><h1>Contents</h1><span>${rendered.chapters.length} chapters</span></div><ol>${toc}</ol></nav>
<main class="content">${rendered.html}<footer data-keep-id="k-end" class="guidebook-end"><div class="guidebook-end-card"><p>Should you encounter any issues or challenges while navigating your website, we encourage you to promptly submit a report to our dedicated support channel on Telegram for swift assistance. Simply visit <a href="https://t.me/ShinjiruHosting">https://t.me/ShinjiruHosting</a> and provide details of the problem you are facing. Your understanding and proactive collaboration during the project commencement are greatly appreciated.</p></div><p class="guidebook-end-mark">-End-</p></footer></main>`;

  const styleTag = isPreview ? '<style id="guidebook-print-css">' : "<style>";
  const headExtras = isPreview ? `\n${buildPreviewHeadExtras(nonceAttr)}` : "";
  const bodyContent = isPreview
    ? `<div id="preview-source">${documentBody}</div>\n<div id="preview-stage" aria-live="polite"></div>\n${buildPreviewBootstrapScript(nonceAttr)}`
    : documentBody;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="author" content="Shinjiru Technology Sdn Bhd"><meta name="description" content="WordPress Website Manual for ${escapeHtml(siteName)}"><title>${escapeHtml(siteName)} — WordPress Website Manual</title>
${styleTag}
${jostFontCss}
@page { size: A4; margin: 13mm 12mm 13mm; }
@page front { size: A4; margin: 16mm 14mm 16mm; }
* { box-sizing: border-box; }
html { color: #141518; font-family: "Jost", -apple-system, "Helvetica Neue", Arial, "Liberation Sans", sans-serif; font-size: 10pt; line-height: 1.54; -webkit-font-smoothing: antialiased; }
body { margin: 0; background: #ffffff; }
a { color: inherit; text-decoration: none; }
.front { page: front; height: 265mm; break-after: page; display: flex; flex-direction: column; justify-content: space-between; padding: 6mm 6mm 8mm; background: #ffffff; }
.front-top { display: flex; align-items: center; justify-content: space-between; padding-bottom: 6mm; border-bottom: 0.25mm solid rgba(20, 21, 24, 0.08); }
.brand { width: 38mm; display: block; }
.front-brand-note { color: #847f78; font-size: 7.8pt; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; }
.front-main { padding: 14mm 0 8mm; }
.front-kicker { display: inline-block; margin: 0 0 3.2mm; color: #c90019; font-size: 8.2pt; font-weight: 600; letter-spacing: 0.16em; text-transform: uppercase; }
.front-divider { width: 22mm; height: 0.9mm; margin: 0 0 8mm; border-radius: 999px; background: #c90019; }
.front h1 { max-width: 155mm; margin: 0; color: #141518; font-size: 38pt; font-weight: 600; letter-spacing: -0.03em; line-height: 1.05; }
.front-lead { max-width: 128mm; margin: 6.5mm 0 0; color: #5c5852; font-size: 11.5pt; font-weight: 400; line-height: 1.58; }
.front-footer { display: grid; gap: 6mm; }
.front-meta-card { padding: 7mm 8mm; border-radius: 4.5mm; background: #f8f7f4; border: 0.25mm solid rgba(20, 21, 24, 0.07); }
.meta { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 0.7fr); gap: 5mm 7mm; margin: 0; }
.meta-wide { grid-column: 1 / -1; padding-bottom: 4.5mm; border-bottom: 0.25mm solid rgba(20, 21, 24, 0.08); }
.meta dt { color: #7a756e; font-size: 7pt; font-weight: 600; letter-spacing: 0.11em; text-transform: uppercase; }
.meta dd { margin: 1.2mm 0 0; color: #141518; overflow-wrap: break-word; font-size: 9.5pt; font-weight: 500; line-height: 1.4; }
.meta-wide dd { font-size: 10.5pt; font-weight: 500; color: #141518; }
.toc { page: front; min-height: 265mm; break-after: page; padding: 4mm 4mm; }
.toc-head { display: flex; align-items: center; justify-content: space-between; padding-bottom: 5mm; border-bottom: 0.3mm solid rgba(20, 21, 24, 0.1); }
.toc h1 { margin: 0; color: #141518; font-size: 26pt; font-weight: 600; letter-spacing: -0.03em; line-height: 1; }
.toc-head span { padding: 1.2mm 3.8mm; border-radius: 999px; background: #f3f1ec; color: #5c5852; font-size: 8pt; font-weight: 500; letter-spacing: 0.04em; }
.toc ol { margin: 7mm 0 0; padding: 0; list-style: none; }
.toc li { break-inside: avoid; }
.toc a { display: grid; grid-template-columns: 9.5mm minmax(0, 1fr) auto; align-items: center; gap: 3.5mm; padding: 2.7mm 1mm; border-bottom: 0.2mm solid rgba(20, 21, 24, 0.07); font-size: 9.5pt; font-weight: 500; }
.toc-num { display: inline-grid; width: 7.5mm; height: 5.5mm; place-items: center; border-radius: 999px; background: #f3f1ec; color: #5c5852; font-size: 7.5pt; font-weight: 600; font-variant-numeric: tabular-nums; }
.toc-label { color: #141518; min-width: 0; }
.toc a::after { color: #7a756e; content: target-counter(attr(href), page); font-size: 9pt; font-weight: 500; font-variant-numeric: tabular-nums; }
.toc a.resolved::after { content: none; }
.toc-page { color: #7a756e; font-size: 9pt; font-weight: 500; font-variant-numeric: tabular-nums; }
.content h1 { margin: 0 0 8mm; font-size: 24pt; font-weight: 600; line-height: 1.1; letter-spacing: -0.025em; }
.content { color: #1f2024; }
.chapter-lead { break-inside: avoid; page-break-inside: avoid; margin: 0; padding: 0; }
.list-group { break-inside: avoid; page-break-inside: avoid; margin: 0 0 4mm; }
.instruction-task + .chapter-lead, .chapter-notes + .chapter-lead, .chapter-lead + .chapter-lead { margin-top: 7mm; }
.chapter-intro { position: relative; break-inside: avoid-page; break-after: avoid-page; margin: 0 0 6mm; padding: 5.5mm 6.8mm; border-radius: 4.5mm; background: #f8f7f4; border: 0.25mm solid rgba(20, 21, 24, 0.07); }
.chapter-intro--first { margin-top: 0; }
.content h2 { break-after: avoid-page; page-break-after: avoid; margin: 0; padding: 0; color: #141518; font-size: 18pt; font-weight: 600; line-height: 1.16; letter-spacing: -0.024em; text-wrap: balance; }
.content .chapter-heading--numbered { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: center; column-gap: 3.5mm; padding: 0; }
.content .chapter-number { display: inline-grid; min-width: 8.5mm; height: 7.2mm; padding: 0 2.6mm; place-items: center; border-radius: 999px; background: #c90019; color: #ffffff; font-size: 8.8pt; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
.content .chapter-title { min-width: 0; }
.outline-space { font-size: 0.5pt; color: transparent; }
.content h2:first-child { margin-top: 0; }
.content .chapter-intro p { width: auto; margin: 4mm 0 0; padding: 0; color: #5c5852; font-family: inherit; font-size: 9.5pt; font-weight: 400; line-height: 1.56; text-align: left; text-wrap: pretty; hyphens: none; }
.content h3 { break-after: avoid-page; page-break-after: avoid; margin: 0; padding: 0 0 1.5mm; color: #141518; font-size: 13pt; font-weight: 600; line-height: 1.22; letter-spacing: -0.015em; text-wrap: balance; }
.content .task-heading--numbered { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: center; column-gap: 2.8mm; padding-bottom: 2.2mm; }
.content .task-heading--editorial { max-width: none; padding: 0 0 2.5mm; color: #141518; font-family: inherit; font-size: 12.8pt; font-weight: 600; line-height: 1.22; }
.content .task-code { display: inline-grid; min-width: 10.5mm; height: 6.2mm; padding: 0 2.4mm; place-items: center; border-radius: 999px; background: #fdf1f2; border: 0.25mm solid rgba(201, 0, 25, 0.2); color: #c90019; font-size: 8.2pt; font-weight: 600; letter-spacing: 0.01em; font-variant-numeric: tabular-nums; }
.content .task-title { min-width: 0; }
.content h4 { break-after: avoid-page; page-break-after: avoid; margin: 4.5mm 0 1.8mm; color: #141518; font-size: 10.2pt; font-weight: 600; }
.content p { margin: 0 0 3.2mm; orphans: 4; widows: 3; text-align: left; text-wrap: pretty; hyphens: none; color: #2c2d32; }
.instruction-task { margin: 0 0 5mm; padding: 0; border: 0; }
.instruction-task + .instruction-task { padding-top: 1mm; }
.chapter-intro + .instruction-task, .chapter-heading + .instruction-task { padding-top: 0; }
.instruction-task--visual { break-inside: avoid; page-break-inside: avoid; }
.instruction-task--editorial { break-inside: avoid; page-break-inside: avoid; margin: 0 0 6mm; padding: 0; }
.chapter-notes { margin: 2mm 0 6mm; }
.instruction-body > p:first-child { width: 100%; max-width: none; margin: 1.5mm 0 2.5mm; padding: 0; color: #524f49; font-family: inherit; font-size: 9.5pt; line-height: 1.5; text-align: left; text-indent: 0; hyphens: none; }
.instruction-body > ol:first-child, .instruction-body > ul:first-child { margin-top: 2mm; }
.content ul, .content ol { margin: 0 0 4.5mm; padding: 0; }
.content ul { padding-left: 5mm; }
.content ul > li::marker { color: #c90019; }
.content ol { list-style: none; }
.content ol > li { position: relative; min-height: 7mm; margin: 0 0 1.6mm; padding: 1.4mm 0 1.4mm 10mm; text-align: left; hyphens: none; color: #2c2d32; }
.content .action-index { position: absolute; top: 1.5mm; left: 0; display: grid; width: 6.2mm; height: 6.2mm; place-items: center; border-radius: 999px; background: #141518; color: #ffffff; font-size: 7.5pt; font-weight: 600; font-variant-numeric: tabular-nums; }
.content li { margin: 0 0 1.6mm; }
.content strong { color: #141518; font-weight: 600; }
.content blockquote { break-inside: avoid; margin: 4mm 0 5.5mm; padding: 4mm 5mm; border: 0.25mm solid rgba(201, 0, 25, 0.14); border-radius: 3.5mm; background: #fdf6f6; color: #3a3030; }
.content blockquote::before { display: inline-block; margin-bottom: 1.8mm; padding: 0.5mm 2.5mm; border-radius: 999px; background: rgba(201, 0, 25, 0.1); color: #c90019; content: "Important"; font-size: 6.8pt; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; }
.content blockquote p:last-child { margin-bottom: 0; }
.tip-callout { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: start; gap: 3.5mm; break-inside: avoid-page; margin: 4.5mm 0 6mm; padding: 4mm 5mm; border: 0.25mm solid rgba(20, 21, 24, 0.08); border-radius: 3.5mm; background: #f8f7f4; color: #2c2d32; }
.tip-callout > strong { display: inline-grid; min-height: 5.8mm; padding: 0 2.8mm; place-items: center; border-radius: 999px; background: #141518; color: #ffffff; font-size: 7.2pt; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1; }
.tip-callout > p { margin: 0; padding: 0; color: #403d39; font-size: 9.3pt; line-height: 1.55; text-align: left; text-indent: 0; }
.content figure { display: grid; justify-items: center; break-inside: avoid-page; page-break-inside: avoid; width: 100%; margin: 2mm 0 0.5mm; padding: 0; border: 0 !important; border-radius: 0; outline: 0; background: transparent; box-shadow: none; }
.content .figure-frame { display: inline-block; max-width: 100%; padding: 1.6mm; border-radius: 3mm; background: #f6f5f2; border: 0.25mm solid rgba(20, 21, 24, 0.08); }
.content figure img, .content img { display: block; width: auto; height: auto; max-width: 100%; max-height: 106mm; margin: 0 auto; padding: 0; border: 0.2mm solid rgba(20, 21, 24, 0.08); border-radius: 1.8mm; outline: 0; background: #ffffff; box-shadow: none; object-fit: contain; object-position: top center; }
.chapter-lead .instruction-task--visual figure img, .instruction-task--steps figure img { max-height: 118mm; }
.content figure figcaption, .content .figure-caption { width: auto; max-width: 96%; margin: 1.5mm auto 0; color: #7a756e; font-size: 7.8pt; font-weight: 400; line-height: 1.35; text-align: center; }
.content .figure-caption { break-before: avoid-page; }
.content code { font-family: "Liberation Mono", "DejaVu Sans Mono", ui-monospace, Consolas, Menlo, monospace; font-size: 0.84em; padding: 0.35mm 1.5mm; border-radius: 1.4mm; background: #f3f1ec; border: 0.2mm solid rgba(20, 21, 24, 0.08); color: #141518; }
.content pre code { padding: 0; border: 0; background: transparent; }
.content table { width: 100%; margin: 4.5mm 0 5.5mm; border-collapse: collapse; break-inside: auto; font-family: inherit; font-size: 8.8pt; }
.content thead { display: table-header-group; }
.content tr { break-inside: avoid-page; page-break-inside: avoid; }
.content th, .content td { padding: 2.8mm 3.4mm; border: 0; border-bottom: 0.22mm solid rgba(20, 21, 24, 0.08); text-align: left; vertical-align: top; line-height: 1.46; }
.content th { background: #f3f1ec; color: #141518; font-size: 7.4pt; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; border-top: 0.3mm solid rgba(20, 21, 24, 0.14); border-bottom: 0.35mm solid rgba(20, 21, 24, 0.16); }
.content tbody tr:nth-child(even) td { background: #faf9f6; }
.content pre { overflow-wrap: anywhere; white-space: pre-wrap; break-inside: avoid; padding: 3.5mm 4.5mm; border-radius: 3mm; background: #f6f5f2; border: 0.25mm solid rgba(20, 21, 24, 0.08); }
.content hr { margin: 7mm 0; border: 0; border-top: 0.25mm solid rgba(20, 21, 24, 0.08); }
.guidebook-end { break-inside: avoid; page-break-inside: avoid; margin-top: 9mm; padding-top: 6mm; border-top: 0.35mm solid rgba(20, 21, 24, 0.16); }
.guidebook-end-card { padding: 5mm 6mm; border-radius: 4mm; background: #f8f7f4; border: 0.25mm solid rgba(20, 21, 24, 0.08); }
.content .guidebook-end-card p { margin: 0; color: #2c2d32; font-size: 9.6pt; line-height: 1.62; text-align: left; }
.content .guidebook-end-card a { color: #c90019; font-weight: 500; text-decoration: underline; text-underline-offset: 0.6mm; }
.content .guidebook-end-mark { margin: 7mm 0 0; color: #5c5852; font-size: 9.5pt; font-weight: 500; letter-spacing: 0.08em; text-align: center; }
.pagedjs_page { position: relative; }
.pdf-page-number { position: absolute; z-index: 20; right: 12mm; bottom: 4.5mm; color: #847f78; font: 500 8pt "Jost", Arial, sans-serif; font-variant-numeric: tabular-nums; }
.pdf-running-header { position: absolute; z-index: 20; top: 4.5mm; left: 12mm; right: 12mm; display: flex; justify-content: space-between; align-items: center; border-bottom: 0.2mm solid rgba(20, 21, 24, 0.08); padding-bottom: 1.5mm; color: #847f78; font: 500 7pt "Jost", Arial, sans-serif; letter-spacing: 0.1em; text-transform: uppercase; }
@media print { .pagedjs_pages, .pagedjs_page { margin: 0 !important; border: 0 !important; box-shadow: none !important; } }
</style>${headExtras}</head><body>
${bodyContent}
</body></html>`;
}

export async function generateGuidebookPdf(snapshot: ScanSnapshot): Promise<{ bytes: Buffer; fileName: string; pages: number }> {
  const html = await buildGuidebookHtml(snapshot);
  const pagedScript = await readFile(path.join(process.cwd(), "node_modules", "pagedjs", "dist", "paged.polyfill.min.js"), "utf8");
  const browser = await launchPdfBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: A4_CONTENT_HEIGHT_PX } });
    // PDF HTML embeds all fonts and screenshots as data: URIs; block every
    // outbound/internal network request from the headless Chromium instance.
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("about:")) {
        return route.continue();
      }
      return route.abort("blockedbyclient");
    });
    await page.addInitScript("window.__name = window.__name || function(f){ return f; }; window.PagedConfig = { auto: false };");
    await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
    await page.evaluate("window.__name = window.__name || function(f){ return f; }; window.PagedConfig = { auto: false };");
    // Trim uniform blank white export margins, downsample screenshots to the
    // 180 DPI print ceiling, and encode as JPEG so Chromium/Skia embeds native
    // /DCTDecode streams instead of multi-megabyte raw /FlateDecode RGB arrays.
    await page.evaluate(async ({ maxWidth, maxHeight, quality }) => {
      const images = Array.from(document.querySelectorAll<HTMLImageElement>(".content img"));
      await Promise.all(images.map(async (image) => {
        try { await image.decode(); } catch { return; }
        const sourceWidth = image.naturalWidth;
        const sourceHeight = image.naturalHeight;
        if (sourceWidth < 120 || sourceHeight < 120) return;

        let cropX = 0;
        let cropY = 0;
        let cropWidth = sourceWidth;
        let cropHeight = sourceHeight;
        let wasTrimmed = false;

        const sampleScale = Math.min(1, 1200 / sourceWidth, 800 / sourceHeight);
        const sampleWidth = Math.max(1, Math.round(sourceWidth * sampleScale));
        const sampleHeight = Math.max(1, Math.round(sourceHeight * sampleScale));
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = sampleWidth;
        sampleCanvas.height = sampleHeight;
        const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
        if (sampleContext) {
          sampleContext.drawImage(image, 0, 0, sampleWidth, sampleHeight);
          const pixels = sampleContext.getImageData(0, 0, sampleWidth, sampleHeight).data;
          const isBlank = (x: number, y: number) => {
            const offset = (y * sampleWidth + x) * 4;
            return pixels[offset + 3] < 8 || (pixels[offset] > 248 && pixels[offset + 1] > 248 && pixels[offset + 2] > 248);
          };
          const blankColumn = (x: number) => {
            let samples = 0;
            let nonBlank = 0;
            for (let y = 0; y < sampleHeight; y += 4) {
              samples += 1;
              if (!isBlank(x, y)) nonBlank += 1;
            }
            return nonBlank <= Math.max(1, Math.floor(samples * 0.005));
          };
          const blankRow = (y: number) => {
            let samples = 0;
            let nonBlank = 0;
            for (let x = 0; x < sampleWidth; x += 4) {
              samples += 1;
              if (!isBlank(x, y)) nonBlank += 1;
            }
            return nonBlank <= Math.max(1, Math.floor(samples * 0.005));
          };

          const maxHorizontalTrim = Math.floor(sampleWidth * 0.14);
          const maxVerticalTrim = Math.floor(sampleHeight * 0.08);
          let left = 0;
          let right = sampleWidth - 1;
          let top = 0;
          let bottom = sampleHeight - 1;
          while (left < maxHorizontalTrim && blankColumn(left)) left += 1;
          while (sampleWidth - 1 - right < maxHorizontalTrim && blankColumn(right)) right -= 1;
          while (top < maxVerticalTrim && blankRow(top)) top += 1;
          while (sampleHeight - 1 - bottom < maxVerticalTrim && blankRow(bottom)) bottom -= 1;

          const hasTrim = left + (sampleWidth - 1 - right) >= sampleWidth * 0.025 || top + (sampleHeight - 1 - bottom) >= sampleHeight * 0.025;
          const withinSafeBounds = right - left + 1 >= sampleWidth * 0.72 && bottom - top + 1 >= sampleHeight * 0.84;
          if (hasTrim && withinSafeBounds) {
            cropX = Math.floor(left / sampleScale);
            cropY = Math.floor(top / sampleScale);
            cropWidth = Math.min(sourceWidth - cropX, Math.ceil((right - left + 1) / sampleScale));
            cropHeight = Math.min(sourceHeight - cropY, Math.ceil((bottom - top + 1) / sampleScale));
            wasTrimmed = true;
          }
        }

        const outScale = Math.min(1, maxWidth / cropWidth, maxHeight / cropHeight);
        const alreadyOptimalJpeg = /^data:image\/jpeg;base64,/i.test(image.src) && !wasTrimmed && outScale >= 1;
        if (alreadyOptimalJpeg) return;

        const outWidth = Math.max(1, Math.round(cropWidth * outScale));
        const outHeight = Math.max(1, Math.round(cropHeight * outScale));
        const output = document.createElement("canvas");
        output.width = outWidth;
        output.height = outHeight;
        const outputContext = output.getContext("2d");
        if (!outputContext) return;
        outputContext.fillStyle = "#ffffff";
        outputContext.fillRect(0, 0, outWidth, outHeight);
        outputContext.imageSmoothingEnabled = true;
        outputContext.imageSmoothingQuality = "high";
        outputContext.drawImage(image, cropX, cropY, cropWidth, cropHeight, 0, 0, outWidth, outHeight);
        const encoded = output.toDataURL("image/jpeg", quality);
        if (wasTrimmed || outScale < 1 || encoded.length < image.src.length || !/^data:image\/jpeg;base64,/i.test(image.src)) {
          image.src = encoded;
          if (wasTrimmed) image.classList.add("figure-image--trimmed");
          try { await image.decode(); } catch { /* The original image remains usable. */ }
        }
      }));
    }, { maxWidth: MAX_FIGURE_IMAGE_WIDTH, maxHeight: MAX_FIGURE_IMAGE_HEIGHT, quality: FIGURE_JPEG_QUALITY });
    const optimizedHtml = await page.content();
    const forcedBreakIds = new Set<string>();
    const MAX_PAGINATION_PASSES = 4;

    for (let pass = 0; pass < MAX_PAGINATION_PASSES; pass += 1) {
      if (pass > 0) {
        const breakCss = Array.from(forcedBreakIds)
          .map((id) => `[data-keep-id="${id}"] { break-before: page !important; page-break-before: always !important; }`)
          .join("\n");
        const nextHtml = optimizedHtml.replace("</head>", `<style>${breakCss}</style></head>`);
        await page.setContent(nextHtml, { waitUntil: "load", timeout: 30_000 });
        await page.evaluate("window.__name = window.__name || function(f){ return f; }; window.PagedConfig = { auto: false };");
      }
      await page.addScriptTag({ content: pagedScript });
      const badIds = await page.evaluate(async () => {
        if (document.fonts) await document.fonts.ready;
        const paged = (window as Window & { PagedPolyfill?: { preview: () => Promise<{ total: number }> } }).PagedPolyfill;
        if (!paged) throw new Error("Paged.js failed to initialize");
        await paged.preview();
        const flagged: string[] = [];
        const renderedPages = Array.from(document.querySelectorAll<HTMLElement>(".pagedjs_page"));
        renderedPages.forEach((renderedPage, index) => {
          if (index < 2) return;
          const area = renderedPage.querySelector<HTMLElement>(".pagedjs_area");
          if (!area) return;
          const areaRect = area.getBoundingClientRect();
          if (areaRect.height < 100) return;
          const blocks = Array.from(area.querySelectorAll<HTMLElement>("[data-keep-id]"));
          for (const el of blocks) {
            const id = el.getAttribute("data-keep-id");
            if (!id || el.hasAttribute("data-split-from")) continue;
            const parentKeep = el.parentElement?.closest<HTMLElement>("[data-keep-id]");
            if (parentKeep && flagged.includes(parentKeep.getAttribute("data-keep-id") || "")) continue;
            const rect = el.getBoundingClientRect();
            const offsetFromTop = rect.top - areaRect.top;
            if (offsetFromTop <= 28) continue;
            const orphanedLead = el.classList.contains("chapter-lead") && !el.querySelector(".instruction-task, table, ul, ol");
            const isSplit = el.hasAttribute("data-split-to") || orphanedLead || document.querySelectorAll(`.pagedjs_page [data-keep-id="${id}"]`).length > 1;
            const startsAtBottom = offsetFromTop > areaRect.height * 0.72;
            if (isSplit || startsAtBottom) {
              flagged.push(id);
              break;
            }
          }
        });
        return flagged;
      });
      const newlyFlagged = badIds.filter((id) => !forcedBreakIds.has(id));
      if (newlyFlagged.length === 0) break;
      newlyFlagged.forEach((id) => forcedBreakIds.add(id));
    }

    const pages = await page.evaluate(async () => {
      // Paged.js 0.4.x does not clone <thead> onto split continuation tables.
      // Clone the header and spill any overflowing bottom row to the next
      // continuation fragment so no row is ever clipped at the page boundary.
      const splitTables = Array.from(document.querySelectorAll<HTMLTableElement>(".pagedjs_page table[data-split-from]"));
      splitTables.forEach((splitTable, idx) => {
        if (splitTable.querySelector("thead")) return;
        const ref = splitTable.getAttribute("data-split-from");
        const origin = ref ? document.querySelector<HTMLTableElement>(`.pagedjs_page table[data-ref="${ref}"]`) : null;
        const thead = origin?.querySelector("thead");
        if (!thead) return;
        splitTable.prepend(thead.cloneNode(true));
        const pageArea = splitTable.closest<HTMLElement>(".pagedjs_area");
        const myRef = splitTable.getAttribute("data-ref");
        const nextTable = splitTables.slice(idx + 1).find((candidate) => {
          const from = candidate.getAttribute("data-split-from");
          return from === ref || Boolean(myRef && from === myRef);
        });
        const tbody = splitTable.querySelector("tbody");
        const nextTbody = nextTable?.querySelector("tbody");
        const pageHasOverflow = (area: HTMLElement) => {
          const areaRect = area.getBoundingClientRect();
          return Array.from(area.querySelectorAll("tr, p, blockquote, aside, li, figure")).some((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && (rect.bottom > areaRect.bottom + 0.5 || rect.right > areaRect.right + 0.5);
          });
        };
        if (pageArea && tbody && nextTbody) {
          let guard = 0;
          while (guard < 4 && tbody.lastElementChild && pageHasOverflow(pageArea)) {
            nextTbody.prepend(tbody.lastElementChild);
            guard += 1;
          }
        }
        if (pageArea && pageHasOverflow(pageArea)) {
          // If repeating the header would still push any trailing row or paragraph
          // outside the page box, drop the cloned header rather than clipping content.
          splitTable.querySelector("thead")?.remove();
        }
      });
      const renderedPages = Array.from(document.querySelectorAll<HTMLElement>(".pagedjs_page"));
      const chapterPages = new Map<string, number>();
      renderedPages.forEach((renderedPage, index) => {
        renderedPage.querySelectorAll<HTMLElement>("[id^='chapter-']").forEach((heading) => chapterPages.set(heading.id, index + 1));
        // Title sheet stays unnumbered. Contents and all instruction pages
        // receive concrete page numbers because Chromium does not reliably
        // paint Paged.js margin-box counters into the final PDF.
        if (index >= 1) {
          const pageLabel = document.createElement("span");
          pageLabel.className = "pdf-page-number";
          pageLabel.textContent = String(index + 1);
          renderedPage.append(pageLabel);
        }
        // Title sheet and contents stay deliberately quiet.
        // Each instruction page gets the same reserved header zone.
        if (index >= 2) {
          const runningHeader = document.createElement("div");
          runningHeader.className = "pdf-running-header";
          runningHeader.innerHTML = "<span>WordPress website manual</span><span>Shinjiru</span>";
          renderedPage.append(runningHeader);
        }
      });
      document.querySelectorAll<HTMLAnchorElement>(".pagedjs_page .toc a[href^='#chapter-']").forEach((link) => {
        const pageNumber = chapterPages.get(link.hash.slice(1));
        if (!pageNumber) return;
        link.classList.add("resolved");
        const pageLabel = document.createElement("span");
        pageLabel.className = "toc-page";
        pageLabel.textContent = String(pageNumber);
        link.append(pageLabel);
      });
      // Paged.js has already created the internal page boxes and their content
      // margins. This late print rule controls only Chromium's physical sheet,
      // preventing its default top/bottom print margin from wrapping page 1.
      const physicalPageStyle = document.createElement("style");
      physicalPageStyle.textContent = "@page { size: 210mm 297mm; margin: 0; }";
      document.head.append(physicalPageStyle);
      return renderedPages.length;
    });
    await page.waitForFunction(() => document.querySelectorAll(".pagedjs_page").length > 0, undefined, { timeout: 30_000 });
    const pdf = await page.pdf({
      format: "A4",
      margin: { top: "0", right: "0", bottom: "0", left: "0" },
      printBackground: true,
      preferCSSPageSize: true,
      tagged: true,
      outline: true,
    });
    const siteName = new URL(snapshot.siteUrl).hostname.replace(/^www\./, "");
    const generatedAt = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    return {
      bytes: Buffer.from(pdf),
      fileName: `${safeFileName(siteName)}-wordpress-guidebook-${GUIDEBOOK_PDF_TEMPLATE_VERSION}-${generatedAt}.pdf`,
      pages,
    };
  } finally {
    await browser.close();
  }
}
