import { redirect } from "next/navigation";
import AuthCard from "@/app/components/AuthCard";
import { getAuthOverview } from "@/lib/scans/dal";
import { defaultHomePath, safeNextPath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [{ user, needsSetup }, { next }] = await Promise.all([
    getAuthOverview(),
    searchParams,
  ]);

  if (needsSetup) {
    redirect("/setup");
  }

  if (user) {
    redirect(safeNextPath(next, defaultHomePath(user.role)));
  }

  return <AuthCard mode="signin" nextUrl={safeNextPath(next, "")} variant="page" />;
}
