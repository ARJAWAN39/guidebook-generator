"use client";

import React from "react";

interface PresetUrlsProps {
  onSelectUrl: (url: string) => void;
}

const PRESET_SITES = [
  { name: "Linear App", url: "https://linear.app", icon: "📐", tag: "Issue Tracking" },
  { name: "GitHub", url: "https://github.com", icon: "🐙", tag: "Code & CI/CD" },
  { name: "Stripe", url: "https://stripe.com", icon: "💳", tag: "Payments & Billing" },
  { name: "Notion", url: "https://notion.so", icon: "📝", tag: "Docs & Workspace" },
];

const CLIENT_SITES = [
  { name: "TMS PLUS", url: "https://tmsplus.six.my/wp-admin", icon: "🏢", tag: "Client Site" },
];

export default function PresetUrls({ onSelectUrl }: PresetUrlsProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          🏢 Client Sites:
        </span>
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: "12px"
      }}>
        {CLIENT_SITES.map((site) => (
          <button
            key={site.url}
            onClick={() => onSelectUrl(site.url)}
            className="glass-card"
            style={{
              padding: "12px 16px",
              display: "flex",
              alignItems: "center",
              gap: "12px",
              cursor: "pointer",
              textAlign: "left",
              background: "rgba(30, 41, 59, 0.4)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              transition: "all 0.25s ease"
            }}
          >
            <span style={{ fontSize: "1.4rem" }}>{site.icon}</span>
            <div>
              <div style={{ fontSize: "0.9rem", fontWeight: "600", color: "#f8fafc" }}>
                {site.name}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {site.tag}
              </div>
            </div>
          </button>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          ⚡ Or Try a Sample Web Application:
        </span>
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: "12px"
      }}>
        {PRESET_SITES.map((site) => (
          <button
            key={site.url}
            onClick={() => onSelectUrl(site.url)}
            className="glass-card"
            style={{
              padding: "12px 16px",
              display: "flex",
              alignItems: "center",
              gap: "12px",
              cursor: "pointer",
              textAlign: "left",
              background: "rgba(30, 41, 59, 0.4)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              transition: "all 0.25s ease"
            }}
          >
            <span style={{ fontSize: "1.4rem" }}>{site.icon}</span>
            <div>
              <div style={{ fontSize: "0.9rem", fontWeight: "600", color: "#f8fafc" }}>
                {site.name}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {site.tag}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
