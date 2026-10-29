"use client";

import { useEffect } from "react";

export default function Error({ retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error("Guidebook dashboard error"); }, []);
  return <main className="app-shell"><div className="glass-card" style={{ margin: "12vh auto", maxWidth: 720, padding: 32, textAlign: "center" }}><p className="eyebrow">Something went wrong</p><h1>We could not load this dashboard state.</h1><p style={{ color: "var(--text-secondary)" }}>Your saved scans are safe. Try again or return to the dashboard.</p><div style={{ display: "flex", justifyContent: "center", gap: 12 }}><button className="button-primary" onClick={retry}>Try again</button><a className="button-secondary" href="/">Dashboard</a></div></div></main>;
}
