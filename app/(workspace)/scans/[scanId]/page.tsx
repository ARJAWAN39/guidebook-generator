import { redirect } from "next/navigation";
import AccessRestricted from "@/app/components/AccessRestricted";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { defaultHomePath, isTerminalScanStatus } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function ScanEntryPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}`);

  if (access.status === "forbidden") {
    return (
      <AccessRestricted
        message="You do not have permission to view this guidebook."
        homeHref={defaultHomePath(access.user.role)}
      />
    );
  }

  if (isTerminalScanStatus(access.snapshot.status)) {
    redirect(`/scans/${scanId}/guidebook`);
  }

  redirect(`/scans/${scanId}/monitor`);
}
