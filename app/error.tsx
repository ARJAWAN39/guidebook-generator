"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Error({ retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error("Guidebook dashboard error"); }, []);
  return <main className="system-state"><section><span>Error</span><h1>We could not load this workspace.</h1><p>Your saved guidebooks are safe. Try again or return to the dashboard.</p><div><button onClick={retry}>Try again</button><Link href="/">Dashboard</Link></div></section></main>;
}
