import Link from "next/link";

export default function NotFound() {
  return <main className="app-shell"><div className="glass-card" style={{ margin: "12vh auto", maxWidth: 720, padding: 32, textAlign: "center" }}><p className="eyebrow">404</p><h1>That page is not available.</h1><p style={{ color: "var(--text-secondary)" }}>The guidebook resource may have expired or moved.</p><Link className="button-primary" href="/">Return to dashboard</Link></div></main>;
}
