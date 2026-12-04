import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import AccessRestricted from "@/app/components/AccessRestricted";
import ScanReportShell from "@/app/components/ScanReportShell";
import { loadAuthorizedScan } from "@/lib/scans/dal";
import { hasCapability } from "@/lib/scans/rbac";
import { defaultHomePath, isTerminalScanStatus } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function ScanReportLayout({
  params,
  children,
}: {
  params: Promise<{ scanId: string }>;
  children: ReactNode;
}) {
  const { scanId } = await params;
  const access = await loadAuthorizedScan(scanId, `/scans/${scanId}/guidebook`);

  if (access.status === "forbidden") {
    return (
      <AccessRestricted
        message="You do not have permission to view this guidebook."
        homeHref={defaultHomePath(access.user.role)}
      />
    );
  }

  if (!isTerminalScanStatus(access.snapshot.status)) {
    redirect(`/scans/${scanId}/monitor`);
  }

  return (
    <ScanReportShell
      initialSnapshot={access.snapshot}
      canViewDiagnostics={hasCapability(access.user, "scan.diagnostics.read")}
    >
      {children}
    </ScanReportShell>
  );
}
