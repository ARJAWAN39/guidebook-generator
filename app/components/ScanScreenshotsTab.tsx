"use client";

import Image from "next/image";
import { useScanReport } from "./ScanReportContext";

export default function ScanScreenshotsTab() {
  const { snapshot } = useScanReport();

  return (
    <section>
      <div className="section-heading" style={{ marginBottom: "16px", padding: "24px clamp(20px, 4vw, 38px) 0" }}>
        <div>
          <h2>Annotated Visual Evidence</h2>
          <p>Screenshots captured with red UI highlight boxes and step badges.</p>
        </div>
      </div>
      {snapshot.screens.length ? (
        <div className="evidence-grid">
          {snapshot.screens.map((screen) => (
            <article className="glass-card evidence-card" key={screen.id}>
              {screen.screenshotUrl ? (
                <Image
                  src={screen.screenshotUrl}
                  alt={`${screen.title} evidence`}
                  width={720}
                  height={450}
                  unoptimized
                  style={{ borderRadius: "8px 8px 0 0", width: "100%", height: "auto" }}
                />
              ) : (
                <div className="image-placeholder">No preview</div>
              )}
              <div className="evidence-copy" style={{ padding: "16px" }}>
                <div style={{ display: "flex", gap: "6px", marginBottom: "8px" }}>
                  <span className="badge badge-indigo">{screen.adapter}</span>
                  <span className="badge badge-emerald">{screen.screenType}</span>
                </div>
                <h3 style={{ fontSize: "1.1rem", marginBottom: "4px" }}>{screen.title}</h3>
                {screen.fullPageScreenshotUrl && (
                  <a href={screen.fullPageScreenshotUrl} target="_blank" rel="noreferrer" style={{ color: "#38bdf8", fontSize: "0.85rem" }}>
                    Open full-page screenshot ↗
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="glass-card empty-state" style={{ padding: "40px", textAlign: "center" }}>
          No screenshots were captured.
        </div>
      )}
    </section>
  );
}
