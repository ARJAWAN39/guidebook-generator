import ScanMissingFiguresTab from "@/app/components/ScanMissingFiguresTab";
import { loadAuthorizedScan } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ScanMissingFiguresPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/missing-figures`);
  if (access.status !== "ok") return null;

  return <ScanMissingFiguresTab />;
}
