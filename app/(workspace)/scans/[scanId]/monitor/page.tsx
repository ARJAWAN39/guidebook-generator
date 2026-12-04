import { redirect } from "next/navigation";
import AccessRestricted from "@/app/components/AccessRestricted";
import ScanMonitorClient from "@/app/components/ScanMonitorClient";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { defaultHomePath, isTerminalScanStatus } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function ScanMonitorPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/monitor`);

  if (access.status === "forbidden") {
    return (
      <AccessRestricted
        message="You do not have permission to monitor this scan."
        homeHref={defaultHomePath(access.user.role)}
      />
    );
  }

  if (isTerminalScanStatus(access.snapshot.status)) {
    redirect(`/scans/${scanId}/guidebook`);
  }

  return <ScanMonitorClient initialSnapshot={access.snapshot} />;
}
