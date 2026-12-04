import AccountPasswordView from "@/app/components/AccountPasswordView";
import { requireAuthenticatedUser } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function AccountPasswordPage() {
  const user = await requireAuthenticatedUser("/account/password");

  return <AccountPasswordView user={user} />;
}
