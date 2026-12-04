import AccessRestricted from "@/app/components/AccessRestricted";
import ScanUnderstandingTab from "@/app/components/ScanUnderstandingTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { hasCapability } from "@/lib/scans/rbac";

export const dynamic = "force-dynamic";

export default async function ScanUnderstandingPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/understanding`);
  if (access.status !== "ok") return null;

  if (!hasCapability(access.user, "scan.diagnostics.read")) {
    return (
      <AccessRestricted
        message="System Understanding diagnostics are restricted to Developer accounts."
        homeHref={`/scans/${scanId}/guidebook`}
      />
    );
  }

  return <ScanUnderstandingTab />;
}
