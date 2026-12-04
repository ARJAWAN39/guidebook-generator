import AccessRestricted from "@/app/components/AccessRestricted";
import ScanSafetyLogTab from "@/app/components/ScanSafetyLogTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { hasCapability } from "@/lib/scans/rbac";

export const dynamic = "force-dynamic";

export default async function ScanSafetyLogPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/safety-log`);
  if (access.status !== "ok") return null;

  if (!hasCapability(access.user, "scan.diagnostics.read")) {
    return (
      <AccessRestricted
        message="Navigation Safety & Guard logs are restricted to Developer accounts."
        homeHref={`/scans/${scanId}/guidebook`}
      />
    );
  }

  return <ScanSafetyLogTab />;
}
