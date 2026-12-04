import ScanScreenshotsTab from "@/app/components/ScanScreenshotsTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ScanScreenshotsPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/screenshots`);
  if (access.status !== "ok") return null;

  return <ScanScreenshotsTab />;
}
