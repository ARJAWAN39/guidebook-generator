import type { ReactNode } from "react";
import OpsShell from "@/app/components/OpsShell";
import { getCurrentUser, getDeveloperSystemSnapshot, getWorkspaceScans } from "@/lib/scans/dal";
import { getSystemTelemetrySummary } from "@/lib/scans/db";
import { hasCapability } from "@/lib/scans/rbac";

export const dynamic = "force-dynamic";

export default async function OpsLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    return <>{children}</>;
  }

  const canReadWorker = hasCapability(user, "worker.read");
  const canReadAllScans = hasCapability(user, "scan.read.all");
  const [devSnapshot, telemetry, scans] = await Promise.all([
    canReadWorker ? getDeveloperSystemSnapshot().catch(() => null) : Promise.resolve(null),
    !canReadWorker && canReadAllScans ? getSystemTelemetrySummary().catch(() => null) : Promise.resolve(null),
    getWorkspaceScans(user).catch(() => []),
  ]);

  const guidebookCount = canReadAllScans
    ? (devSnapshot?.telemetry.totalScans ?? telemetry?.totalScans ?? scans.length)
    : scans.length;
  const workerRunning = devSnapshot ? devSnapshot.worker.running : true;

  return (
    <OpsShell
      user={user}
      guidebookCount={guidebookCount}
      workerRunning={workerRunning}
      workerAvailable={devSnapshot?.worker.available ?? false}
    >
      {children}
    </OpsShell>
  );
}
