import { redirect } from "next/navigation";
import MarketingLanding from "./components/MarketingLanding";
import { getAuthOverview } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { user, needsSetup } = await getAuthOverview();

  if (needsSetup && !user) {
    redirect("/setup");
  }

  if (user) {
    redirect(defaultHomePath(user.role));
  }

  return <MarketingLanding />;
}
