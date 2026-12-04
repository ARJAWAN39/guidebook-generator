import Link from "next/link";

interface AccessRestrictedProps {
  title?: string;
  message: string;
  homeHref: string;
  homeLabel?: string;
}

export default function AccessRestricted({
  title = "Access restricted",
  message,
  homeHref,
  homeLabel = "Return to workspace",
}: AccessRestrictedProps) {
  return (
    <section className="restricted-card" aria-labelledby="restricted-title">
      <span className="restricted-badge">403 · Permission required</span>
      <h1 id="restricted-title">{title}</h1>
      <p>{message}</p>
      <div className="restricted-card-actions">
        <Link href={homeHref} className="btn-shinjiru-primary">
          {homeLabel}
        </Link>
        <Link href="/guidebooks" className="btn-shinjiru-secondary">
          View guidebooks
        </Link>
      </div>
    </section>
  );
}
