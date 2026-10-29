"use client";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return <html lang="en"><body style={{ background: "#070b16", color: "#f8fafc", fontFamily: "system-ui", padding: 40 }}><main style={{ maxWidth: 640, margin: "15vh auto", textAlign: "center" }}><h1>Guidebook Automation is temporarily unavailable.</h1><p>Please try again.</p><button onClick={retry}>Try again</button></main></body></html>;
}
