import GuidebooksLibrary from "@/app/components/GuidebooksLibrary";
import { getWorkspaceScans, requireAuthenticatedUser } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function GuidebooksPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const [user, { q }] = await Promise.all([
    requireAuthenticatedUser("/guidebooks"),
    searchParams,
  ]);
  const scans = await getWorkspaceScans(user);
  const isDeveloper = user.role === "developer";

  return (
    <GuidebooksLibrary
      scans={scans}
      initialQuery={q || ""}
      opsMode
      isDeveloper={isDeveloper}
    />
  );
}
