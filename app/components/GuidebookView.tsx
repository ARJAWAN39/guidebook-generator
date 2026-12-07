"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { marked } from "marked";
import { GuidebookData } from "../data/mockGuidebook";
import { cleanDisplayGuidebookMarkdown } from "@/lib/scans/display-helpers";

interface GuidebookViewProps {
  guidebook: GuidebookData;
  onReset: () => void;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[ch] || ch);
}

function renderSafeMarkdown(markdown: string): string {
  const renderer = new marked.Renderer();
  renderer.html = () => "";
  renderer.link = ({ href, title, tokens }) => {
    const text = renderer.parser.parseInline(tokens);
    const safeHref = href.startsWith("#") || /^https?:\/\//i.test(href) ? escapeHtmlAttr(href) : "#";
    const safeTitle = title ? ` title="${escapeHtmlAttr(title)}"` : "";
    return `<a href="${safeHref}"${safeTitle} rel="noopener noreferrer">${text}</a>`;
  };
  renderer.image = ({ href, text }) => {
    const safeSrc =
      href.startsWith("/api/scans/") || /^data:image\/(?:png|jpeg|webp);base64,/i.test(href)
        ? escapeHtmlAttr(href)
        : "";
    if (!safeSrc) return "";
    return `<img src="${safeSrc}" alt="${escapeHtmlAttr(text || "Guidebook screenshot")}">`;
  };
  return marked.parse(markdown, { async: false, renderer }) as string;
}

export default function GuidebookView({ guidebook, onReset }: GuidebookViewProps) {
  const [activeTab, setActiveTab] = useState<"rendered" | "raw" | "steps">("rendered");
  const [copied, setCopied] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 300);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Configure marked for clean HTML rendering
  const cleanedMarkdown = useMemo(
    () => cleanDisplayGuidebookMarkdown(guidebook.markdown),
    [guidebook.markdown],
  );
  const htmlContent = useMemo(() => {
    try {
      return renderSafeMarkdown(cleanedMarkdown);
    } catch {
      return "<p>Error parsing markdown guidebook content.</p>";
    }
  }, [cleanedMarkdown]);

  // Figures load from the same-origin screens route: a photo viewed before
  // its bytes finish uploading 404s once, so retry a few times before
  // degrading to a note instead of a broken icon.
  const contentRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const swapBroken = (img: HTMLImageElement) => {
      if (img.dataset.gbFallbackApplied) return;
      img.dataset.gbFallbackApplied = "1";
      const note = document.createElement("div");
      note.textContent = "Screenshot unavailable. Refresh the page after the scan finishes uploading.";
      note.className = "reader-missing-figure";
      img.replaceWith(note);
    };
    const retryOrSwap = (img: HTMLImageElement) => {
      const n = Number(img.dataset.gbRetries || 0);
      if (n >= 3) { swapBroken(img); return; }
      img.dataset.gbRetries = String(n + 1);
      window.setTimeout(() => {
        const sep = img.src.includes("?") ? "&" : "?";
        img.src = `${img.src.split("#")[0].split("?")[0]}${sep}retry=${n + 1}`;
      }, 4000);
    };
    const onError = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t && t.tagName === "IMG") retryOrSwap(t as HTMLImageElement);
    };
    root.addEventListener("error", onError, true);
    root.querySelectorAll("img").forEach((img) => {
      const el = img as HTMLImageElement;
      if (el.complete && el.naturalWidth === 0) retryOrSwap(el);
    });
    return () => root.removeEventListener("error", onError, true);
  }, [htmlContent]);

  const handleCopyMarkdown = () => {
    navigator.clipboard.writeText(guidebook.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([guidebook.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `guidebook-${guidebook.url.replace(/https?:\/\//, "").replace(/[^a-zA-Z0-9]/g, "-")}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="reader-shell">
      {/* Top Banner / Actions Bar */}
      <header className="reader-header">
        <div>
          <div className="reader-meta">
            <span>Ready</span><span>{guidebook.stepsCount} steps</span><span>{guidebook.readTimeMinutes} min read</span>
          </div>
          <h2>{guidebook.title}</h2>
          <a className="reader-site" href={guidebook.url} target="_blank" rel="noreferrer">{guidebook.url}</a>
        </div>

        {/* Primary Action Buttons */}
        <div className="reader-actions">
          <button className="btn-secondary" onClick={handleCopyMarkdown}>
            {copied ? "Copied" : "Copy Markdown"}
          </button>
          <button className="btn-secondary" onClick={handleDownloadMarkdown}>
            Download .MD
          </button>
          <button className="btn-primary" onClick={onReset}>
            New guidebook
          </button>
        </div>
      </header>

      {/* Tabs Navigation */}
      <nav className="reader-tabs" aria-label="Guidebook views">
        <button
          className={activeTab === "rendered" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("rendered")}
        >
          Guidebook
        </button>
        <button
          className={activeTab === "raw" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("raw")}
        >
          Markdown
        </button>
        <button
          className={activeTab === "steps" ? "btn-primary" : "btn-secondary"}
          onClick={() => setActiveTab("steps")}
        >
          Section index
        </button>
      </nav>

      {/* Main Content Render Area */}
      {activeTab === "rendered" && (
        <div className="reader-layout">
          {/* Sticky TOC sidebar */}
          <aside className="reader-toc">
            <strong>Contents</strong>
            <div>
              {(htmlContent.match(/<h[23][^>]*>(.*?)<\/h[23]>/gi) ?? []).map((h, idx) => {
                const level = parseInt(h[2], 10);
                const text = h.replace(/<[^>]+>/g, "");
                const truncated = text.length > 32 ? `${text.slice(0, 32)}…` : text;
                return (
                  <div key={idx} className={`reader-toc-level-${level}`}>
                    <a href="#" title={text}>{truncated}</a>
                  </div>
                );
              })}
            </div>
          </aside>
          {/* Main guidebook content */}
          <article className="reader-document">
            <div
              className="guidebook-markdown"
              ref={contentRef}
              dangerouslySetInnerHTML={{ __html: htmlContent }}
            />

            <div className="guidebook-footer-actions">
              <div className="guidebook-footer-info">
                <span className="guidebook-footer-badge">End of guidebook</span>
                <span className="guidebook-footer-count">
                  {guidebook.stepsCount} documented steps
                </span>
              </div>
              <button
                type="button"
                className="guidebook-back-to-top-inline"
                onClick={scrollToTop}
                aria-label="Back to top"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
                <span>Back to top</span>
              </button>
            </div>
          </article>
        </div>
      )}

      {activeTab === "raw" && (
        <section className="reader-source">
          <div className="reader-source-head">
            <span>Markdown source</span>
            <button className="btn-secondary" onClick={handleCopyMarkdown}>
              {copied ? "Copied" : "Copy Source"}
            </button>
          </div>
          <pre>
            <code>{guidebook.markdown}</code>
          </pre>
        </section>
      )}

      {activeTab === "steps" && (() => {
        const headings = (htmlContent.match(/<h[23][^>]*>(.*?)<\/h[23]>/gi) ?? []).map((h, idx) => ({
          idx,
          level: parseInt(h[2], 10),
          title: h.replace(/<[^>]+>/g, "").trim(),
        }));
        return (
          <section className="reader-index">
            <h3>Guidebook sections</h3>
            <div>
              {headings.map((section) => (
                <div key={section.idx} className={`reader-index-row level-${section.level}`}>
                  <span>{String(section.idx + 1).padStart(2, "0")}</span><strong>{section.title}</strong>
                </div>
              ))}
              {headings.length === 0 && (
                <p>No sections found in this guidebook.</p>
              )}
            </div>
          </section>
        );
      })()}

      {showBackToTop && (
        <button
          type="button"
          className="back-to-top-btn"
          onClick={scrollToTop}
          aria-label="Back to top"
          title="Scroll back to top"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
          <span>Back to top</span>
        </button>
      )}
    </div>
  );
}
