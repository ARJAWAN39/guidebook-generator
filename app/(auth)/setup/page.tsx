import { redirect } from "next/navigation";
import AuthCard from "@/app/components/AuthCard";
import { getAuthOverview } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const { user, needsSetup } = await getAuthOverview();

  if (user) {
    redirect(defaultHomePath(user.role));
  }

  if (!needsSetup) {
    redirect("/login");
  }

  return <AuthCard mode="setup" variant="page" />;
}
