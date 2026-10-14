"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { marked } from "marked";
import { GuidebookData } from "../data/mockGuidebook";

interface GuidebookViewProps {
  guidebook: GuidebookData;
  onReset: () => void;
}

export default function GuidebookView({ guidebook, onReset }: GuidebookViewProps) {
  const [activeTab, setActiveTab] = useState<"rendered" | "raw" | "steps">("rendered");
  const [copied, setCopied] = useState(false);

  // Configure marked for clean HTML rendering
  const htmlContent = useMemo(() => {
    try {
      return marked.parse(guidebook.markdown, { async: false }) as string;
    } catch {
      return "<p>Error parsing markdown guidebook content.</p>";
    }
  }, [guidebook.markdown]);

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
      note.textContent = "⚠️ Screenshot missing: the photo was not ready when viewed. Refresh the page — it loads once the scan finishes uploading.";
      note.setAttribute("style", "border:1px solid rgba(225,29,72,.4);background:rgba(225,29,72,.08);color:#fda4af;border-radius:8px;padding:12px 16px;margin:12px 0;font-size:.85rem;");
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
    <div style={{
      width: "100%",
      maxWidth: "1000px",
      margin: "30px auto 60px",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>
      {/* Top Banner / Actions Bar */}
      <div className="glass-card" style={{
        padding: "24px 32px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "16px",
        border: "1px solid rgba(16, 185, 129, 0.3)",
        background: "rgba(15, 23, 42, 0.85)"
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span className="badge badge-emerald">Guidebook Ready</span>
            <span className="badge badge-indigo">{guidebook.stepsCount} Interactive Steps</span>
            <span className="badge badge-pink">{guidebook.readTimeMinutes} Min Read</span>
          </div>
          <h2 style={{ fontSize: "1.6rem", fontWeight: "700", marginTop: "8px", color: "#f8fafc" }}>
            {guidebook.title}
          </h2>
          <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "4px" }}>
            Scanned URL: <a href={guidebook.url} target="_blank" rel="noreferrer" style={{ color: "#38bdf8", textDecoration: "underline" }}>{guidebook.url}</a>
          </p>
        </div>

        {/* Primary Action Buttons */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button className="btn-secondary" onClick={handleCopyMarkdown}>
            {copied ? "✅ Copied!" : "📋 Copy Markdown"}
          </button>
          <button className="btn-secondary" onClick={handleDownloadMarkdown}>
            📥 Download .MD
          </button>
          <button className="btn-primary" onClick={onReset} style={{ padding: "10px 20px", fontSize: "0.9rem" }}>
            🔄 Scan Another URL
          </button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        paddingBottom: "12px"
      }}>
        <button
          className={activeTab === "rendered" ? "btn-primary" : "btn-secondary"}
          style={{ padding: "8px 18px", fontSize: "0.9rem" }}
          onClick={() => setActiveTab("rendered")}
        >
          📖 Interactive Guidebook
        </button>
        <button
          className={activeTab === "raw" ? "btn-primary" : "btn-secondary"}
          style={{ padding: "8px 18px", fontSize: "0.9rem" }}
          onClick={() => setActiveTab("raw")}
        >
          📝 Raw Markdown
        </button>
        <button
          className={activeTab === "steps" ? "btn-primary" : "btn-secondary"}
          style={{ padding: "8px 18px", fontSize: "0.9rem" }}
          onClick={() => setActiveTab("steps")}
        >
          📊 Step-by-step Index
        </button>
      </div>

      {/* Main Content Render Area */}
      {activeTab === "rendered" && (
        <div style={{ display: "flex", gap: "24px", alignItems: "flex-start" }}>
          {/* Sticky TOC sidebar */}
          <div style={{
            width: "220px",
            flexShrink: 0,
            position: "sticky",
            top: "20px",
            maxHeight: "80vh",
            overflowY: "auto",
            background: "rgba(15, 23, 42, 0.85)",
            border: "1px solid rgba(99, 102, 241, 0.2)",
            borderRadius: "10px",
            padding: "16px",
          }}>
            <div style={{ fontSize: "0.7rem", fontWeight: "800", textTransform: "uppercase", letterSpacing: "1px", color: "#6366f1", marginBottom: "10px" }}>Contents</div>
            <div
              style={{ fontSize: "0.75rem", lineHeight: "1.6", color: "#94a3b8" }}
              dangerouslySetInnerHTML={{
                __html: (htmlContent
                  .match(/<h[23][^>]*>(.*?)<\/h[23]>/gi) ?? [])
                  .map((h) => {
                    const level = parseInt(h[2], 10);
                    const text = h.replace(/<[^>]+>/g, "");
                    const truncated = text.length > 32 ? text.slice(0, 32) + "…" : text;
                    return `<div style="padding-left:${(level - 2) * 10}px; margin-bottom:4px;"><a href="#" style="color:#94a3b8;text-decoration:none;font-size:0.72rem;" title="${text}">${truncated}</a></div>`;
                  })
                  .join("")
              }}
            />
          </div>
          {/* Main guidebook content */}
          <div className="glass-card" style={{ flex: 1, padding: "40px", background: "rgba(15, 23, 42, 0.75)", minWidth: 0 }}>
            <div
              className="guidebook-markdown"
              ref={contentRef}
              dangerouslySetInnerHTML={{ __html: htmlContent }}
            />
          </div>
        </div>
      )}

      {activeTab === "raw" && (
        <div className="glass-card" style={{ padding: "24px", background: "#090d16" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Markdown Source</span>
            <button className="btn-secondary" style={{ fontSize: "0.78rem", padding: "4px 10px" }} onClick={handleCopyMarkdown}>
              {copied ? "Copied" : "Copy Source"}
            </button>
          </div>
          <pre style={{
            background: "#05070a",
            color: "#38bdf8",
            padding: "20px",
            borderRadius: "10px",
            overflowX: "auto",
            fontSize: "0.9rem",
            lineHeight: "1.6"
          }}>
            <code>{guidebook.markdown}</code>
          </pre>
        </div>
      )}

      {activeTab === "steps" && (() => {
        const headings = (htmlContent.match(/<h[23][^>]*>(.*?)<\/h[23]>/gi) ?? []).map((h, idx) => ({
          idx,
          level: parseInt(h[2], 10),
          title: h.replace(/<[^>]+>/g, "").trim(),
        }));
        return (
          <div className="glass-card" style={{ padding: "32px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <h3 style={{ fontSize: "1.2rem", fontWeight: "600", color: "#f8fafc" }}>
              Guidebook Sections at a Glance
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {headings.map((section) => (
                <div key={section.idx} className="glass-card" style={{ padding: "14px 20px", background: "rgba(30, 41, 59, 0.4)", display: "flex", alignItems: "center", gap: "12px" }}>
                  <span style={{ fontSize: "0.78rem", fontWeight: "700", color: "#6366f1", minWidth: "28px" }}>§{section.idx + 1}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{
                      fontSize: section.level === 2 ? "0.9rem" : "0.82rem",
                      fontWeight: section.level === 2 ? 600 : 400,
                      color: section.level === 2 ? "#e2e8f0" : "#94a3b8",
                      paddingLeft: section.level === 3 ? "12px" : "0",
                    }}>{section.title}</div>
                  </div>
                </div>
              ))}
              {headings.length === 0 && (
                <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No sections found in this guidebook.</div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
