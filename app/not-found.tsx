import Link from "next/link";

export default function NotFound() {
  return <main className="system-state"><section><span>404</span><h1>That page is not available.</h1><p>The guidebook may have expired or moved.</p><div><Link href="/">Return to dashboard</Link></div></section></main>;
}
