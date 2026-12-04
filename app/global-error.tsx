"use client";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return <html lang="en"><body><main className="system-state"><section><span>Guidebook</span><h1>Guidebook is temporarily unavailable.</h1><p>Please try again. Your saved guidebooks are not affected.</p><div><button onClick={retry}>Try again</button></div></section></main></body></html>;
}
