import ScanGuidebookTab from "@/app/components/ScanGuidebookTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ScanGuidebookPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/guidebook`);
  if (access.status !== "ok") return null;

  return <ScanGuidebookTab />;
}
