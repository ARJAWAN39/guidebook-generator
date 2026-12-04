import { redirect } from "next/navigation";
import AuthCard from "@/app/components/AuthCard";
import { getAuthOverview } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const { user, needsSetup } = await getAuthOverview();

  if (needsSetup) {
    redirect("/setup");
  }

  if (user) {
    redirect("/account/password");
  }

  return <AuthCard mode="reset" variant="page" />;
}
