"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { parseGuidebookChapters } from "@/lib/scans/chapter-visibility";
import { useScanReport } from "./ScanReportContext";
import { useTheme } from "./ThemeProvider";

function revisionHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

export default function ScanGuidebookTab() {
  const { snapshot, setSnapshot } = useScanReport();
  const { theme } = useTheme();
  const guidebook = snapshot.guidebook;
  const markdownText = guidebook?.markdown || "";
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const chapters = useMemo(() => parseGuidebookChapters(markdownText), [markdownText]);
  const savedHidden = useMemo(
    () => snapshot.limits?.hiddenChapters || [],
    [snapshot.limits?.hiddenChapters],
  );
  const savedHiddenKey = useMemo(() => [...savedHidden].sort().join(","), [savedHidden]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [draftHidden, setDraftHidden] = useState<string[]>(savedHidden);
  const [savingChapters, setSavingChapters] = useState(false);
  const [chapterError, setChapterError] = useState<string | null>(null);

  useEffect(() => {
    setDraftHidden(savedHidden);
  }, [savedHiddenKey, savedHidden]);

  const draftHiddenSet = useMemo(() => new Set(draftHidden), [draftHidden]);
  const visibleDraftCount = chapters.filter((ch) => !draftHiddenSet.has(ch.key)).length;
  const visibleSavedCount = chapters.filter((ch) => !savedHidden.includes(ch.key)).length;
  const hasUnsavedChanges = useMemo(() => {
    const draftKey = [...draftHidden].sort().join(",");
    return draftKey !== savedHiddenKey;
  }, [draftHidden, savedHiddenKey]);

  const toggleChapter = (key: string) => {
    setChapterError(null);
    setDraftHidden((prev) => {
      if (prev.includes(key)) {
        return prev.filter((item) => item !== key);
      }
      const nextVisible = chapters.length - (prev.length + 1);
      if (nextVisible < 1) {
        setChapterError("Keep at least one chapter visible in the guidebook.");
        return prev;
      }
      return [...prev, key];
    });
  };

  const handleSaveChapters = async () => {
    setSavingChapters(true);
    setChapterError(null);
    try {
      const response = await fetch(`/api/scans/${encodeURIComponent(snapshot.id)}/chapters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hiddenChapters: draftHidden }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        hiddenChapters?: string[];
      };
      if (!response.ok) {
        throw new Error(data.error || "Unable to update chapters");
      }
      const persisted = Array.isArray(data.hiddenChapters) ? data.hiddenChapters : draftHidden;
      setSnapshot({
        ...snapshot,
        limits: {
          ...snapshot.limits,
          hiddenChapters: persisted,
        },
      });
      setDrawerOpen(false);
    } catch (err) {
      setChapterError(err instanceof Error ? err.message : "Unable to update chapters");
    } finally {
      setSavingChapters(false);
    }
  };

  const previewUrl = useMemo(() => {
    if (!markdownText) return "";
    const rev = revisionHash(`${markdownText}|${savedHiddenKey}`);
    return `/api/scans/${encodeURIComponent(snapshot.id)}/preview?v=${encodeURIComponent(rev)}`;
  }, [markdownText, savedHiddenKey, snapshot.id]);

  const [frameState, setFrameState] = useState<{
    url: string;
    ready: boolean;
    height: number;
    pages: number | null;
    error: string | null;
  }>({ url: "", ready: false, height: 0, pages: null, error: null });

  const isCurrent = frameState.url === previewUrl;
  const ready = isCurrent && frameState.ready;
  const frameHeight = isCurrent ? frameState.height : 0;
  const pageCount = isCurrent ? frameState.pages : null;
  const previewError = isCurrent ? frameState.error : null;

  useEffect(() => {
    if (!previewUrl) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data as
        | { type?: string; height?: number; pages?: number; offsetY?: number; message?: string }
        | null;
      if (!data || typeof data !== "object") return;

      if (data.type === "guidebook-preview:ready") {
        setFrameState({
          url: previewUrl,
          ready: true,
          height: typeof data.height === "number" && data.height > 0 ? data.height : 1200,
          pages: typeof data.pages === "number" && data.pages > 0 ? data.pages : null,
          error: null,
        });
        frameWindow.postMessage({ type: "guidebook-preview:theme", theme }, window.location.origin);
      } else if (data.type === "guidebook-preview:resize") {
        if (typeof data.height === "number" && data.height > 0) {
          setFrameState((prev) =>
            prev.url === previewUrl ? { ...prev, height: data.height as number } : prev,
          );
        }
      } else if (data.type === "guidebook-preview:scrollTo") {
        const iframeEl = iframeRef.current;
        if (!iframeEl || typeof data.offsetY !== "number") return;
        const iframeTop = iframeEl.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: Math.max(0, iframeTop + data.offsetY - 84), behavior: "smooth" });
      } else if (data.type === "guidebook-preview:error") {
        setFrameState({
          url: previewUrl,
          ready: false,
          height: 0,
          pages: null,
          error: data.message || "Unable to paginate preview.",
        });
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [previewUrl, theme]);

  useEffect(() => {
    const frameWindow = iframeRef.current?.contentWindow;
    if (!frameWindow) return;
    frameWindow.postMessage({ type: "guidebook-preview:theme", theme }, window.location.origin);
  }, [theme]);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  if (!guidebook) {
    return (
      <div className="glass-card empty-state" style={{ padding: "40px", textAlign: "center" }}>
        <p>No synthesized guidebook content available for this scan.</p>
      </div>
    );
  }

  let runningNum = 0;

  return (
    <article className="guidebook-document is-pdf-proof">
      <div className="guidebook-proof-bar" role="status" aria-live="polite">
        <div className="guidebook-proof-left">
          <span className="guidebook-proof-label">PDF print preview</span>
          <span className="guidebook-proof-meta">
            {previewError
              ? previewError
              : ready && pageCount
                ? `A4 · ${pageCount} ${pageCount === 1 ? "page" : "pages"} · Matches exported PDF`
                : "Laying out A4 print pages…"}
          </span>
        </div>

        {chapters.length > 1 && (
          <button
            type="button"
            className={`chapter-customize-btn${drawerOpen || savedHidden.length > 0 ? " is-active" : ""}`}
            aria-expanded={drawerOpen}
            onClick={() => {
              setChapterError(null);
              if (drawerOpen) setDraftHidden(savedHidden);
              setDrawerOpen((open) => !open);
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
              <circle cx="9" cy="6" r="2" fill="currentColor" />
              <circle cx="15" cy="12" r="2" fill="currentColor" />
              <circle cx="11" cy="18" r="2" fill="currentColor" />
            </svg>
            <span>
              {savedHidden.length > 0
                ? `Chapters (${visibleSavedCount}/${chapters.length})`
                : "Customize chapters"}
            </span>
          </button>
        )}
      </div>

      {drawerOpen && chapters.length > 1 && (
        <section className="chapter-filter-drawer" aria-label="Customize guidebook chapters">
          <div className="chapter-filter-head">
            <div>
              <strong className="chapter-filter-title">Included chapters ({visibleDraftCount} of {chapters.length})</strong>
              <p className="chapter-filter-sub">
                Uncheck chapters your client does not need. Remaining chapters renumber automatically in both preview and PDF export.
              </p>
            </div>
            {draftHidden.length > 0 && (
              <button
                type="button"
                className="chapter-filter-reset"
                onClick={() => {
                  setChapterError(null);
                  setDraftHidden([]);
                }}
              >
                Show all
              </button>
            )}
          </div>

          <div className="chapter-filter-grid">
            {chapters.map((chapter) => {
              const visible = !draftHiddenSet.has(chapter.key);
              if (visible) runningNum += 1;
              const badgeText = visible ? String(runningNum).padStart(2, "0") : "Hidden";
              return (
                <label
                  key={chapter.key}
                  className={`chapter-filter-item${visible ? " is-visible" : " is-hidden"}`}
                >
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => toggleChapter(chapter.key)}
                  />
                  <span className={`chapter-filter-num${visible ? "" : " is-muted"}`}>
                    {badgeText}
                  </span>
                  <span className="chapter-filter-name">{chapter.title}</span>
                  <span className="chapter-filter-steps">
                    {chapter.stepCount} {chapter.stepCount === 1 ? "step" : "steps"}
                  </span>
                </label>
              );
            })}
          </div>

          {chapterError && (
            <p className="chapter-filter-error" role="alert">
              {chapterError}
            </p>
          )}

          <div className="chapter-filter-actions">
            <button
              type="button"
              className="chapter-filter-cancel"
              onClick={() => {
                setDraftHidden(savedHidden);
                setChapterError(null);
                setDrawerOpen(false);
              }}
              disabled={savingChapters}
            >
              Cancel
            </button>
            <button
              type="button"
              className="chapter-filter-apply"
              onClick={handleSaveChapters}
              disabled={savingChapters || !hasUnsavedChanges}
            >
              {savingChapters ? "Updating preview…" : "Apply & update PDF"}
            </button>
          </div>
        </section>
      )}

      {!ready && !previewError && (
        <div className="guidebook-proof-loading" aria-busy="true">
          <div className="guidebook-proof-skeleton-sheet">
            <div className="guidebook-proof-skeleton-bar w-32" />
            <div className="guidebook-proof-skeleton-rule" />
            <div className="guidebook-proof-skeleton-bar w-40" />
            <div className="guidebook-proof-skeleton-bar h-lg w-72" />
            <div className="guidebook-proof-skeleton-bar w-56" />
            <p className="guidebook-proof-loading-note">Formatting A4 pages and screenshots to match the downloadable PDF…</p>
          </div>
        </div>
      )}

      {previewError && (
        <div className="guidebook-proof-error" role="alert">
          <p>{previewError}</p>
        </div>
      )}

      {previewUrl && (
        <iframe
          ref={iframeRef}
          src={previewUrl}
          title="Guidebook PDF preview"
          className={`guidebook-pdf-frame${ready ? " is-ready" : ""}`}
          style={{ height: ready ? `${frameHeight}px` : "1px" }}
          scrolling="no"
          onLoad={() => {
            const frameWindow = iframeRef.current?.contentWindow;
            if (frameWindow) {
              frameWindow.postMessage({ type: "guidebook-preview:theme", theme }, window.location.origin);
            }
          }}
        />
      )}

      <div className="guidebook-footer-actions">
        <div className="guidebook-footer-info">
          <span className="guidebook-footer-badge">End of guidebook</span>
          <span className="guidebook-footer-count">
            {pageCount ? `${pageCount} pages · ` : ""}
            {chapters.length > 0 ? `${visibleSavedCount}/${chapters.length} chapters · ` : ""}
            {guidebook.stepsCount} documented steps · {snapshot.screens.length} screenshots
          </span>
        </div>
        <button type="button" className="guidebook-back-to-top-inline" onClick={scrollToTop} aria-label="Back to top">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
          <span>Back to top</span>
        </button>
      </div>
    </article>
  );
}
