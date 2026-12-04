import ScanConnectForm from "@/app/components/ScanConnectForm";
import { getWorkspaceScans, requireAuthenticatedUser } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ScanPage() {
  const user = await requireAuthenticatedUser("/scan");
  const scans = await getWorkspaceScans(user);

  return <ScanConnectForm scanCount={scans.length} />;
}
