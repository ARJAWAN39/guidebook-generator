import AccessRestricted from "@/app/components/AccessRestricted";
import ScanPlanTab from "@/app/components/ScanPlanTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { hasCapability } from "@/lib/scans/rbac";

export const dynamic = "force-dynamic";

export default async function ScanPlanPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/plan`);
  if (access.status !== "ok") return null;

  if (!hasCapability(access.user, "scan.diagnostics.read")) {
    return (
      <AccessRestricted
        message="Capture plan internals are restricted to Developer accounts."
        homeHref={`/scans/${scanId}/guidebook`}
      />
    );
  }

  return <ScanPlanTab />;
}
