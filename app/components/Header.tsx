"use client";

import React from "react";

export default function Header() {
  return (
    <header style={{
      width: "100%",
      borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
      background: "rgba(7, 9, 14, 0.7)",
      backdropFilter: "blur(16px)",
      position: "sticky",
      top: 0,
      zIndex: 50,
      padding: "16px 24px"
    }}>
      <div style={{
        maxWidth: "1200px",
        margin: "0 auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between"
      }}>
        {/* Logo Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div style={{
            width: "40px",
            height: "40px",
            borderRadius: "12px",
            background: "linear-gradient(135deg, #6366f1 0%, #06b6d4 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 0 20px rgba(99, 102, 241, 0.4)",
            fontSize: "20px"
          }}>
            📖
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span className="gradient-text" style={{ fontSize: "1.3rem", fontWeight: "700", fontFamily: "var(--font-heading)" }}>
                Guidebook Evidence
              </span>
              <span className="badge badge-indigo">Phase 1 • v1.0.1</span>
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "-2px" }}>
              Safe WordPress workflow discovery
            </p>
          </div>
        </div>

        {/* Engine Status & Links */}
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div className="badge badge-emerald" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              backgroundColor: "#10b981",
              boxShadow: "0 0 8px #10b981"
            }}></span>
            Read-only engine
          </div>
        </div>
      </div>
    </header>
  );
}
