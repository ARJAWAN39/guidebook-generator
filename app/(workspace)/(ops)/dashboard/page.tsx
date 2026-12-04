import OpsDashboardView from "@/app/components/OpsDashboardView";
import {
  getAdminOperationsSnapshot,
  getDeveloperSystemSnapshot,
  getWorkspaceScans,
  requireAuthenticatedUser,
} from "@/lib/scans/dal";
import { hasCapability } from "@/lib/scans/rbac";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireAuthenticatedUser("/dashboard");

  const isDev = hasCapability(user, "infrastructure.read");
  const isAdmin = !isDev && hasCapability(user, "scan.read.all");

  const [scans, developerSystem, adminOps] = await Promise.all([
    getWorkspaceScans(user),
    isDev ? getDeveloperSystemSnapshot() : Promise.resolve(null),
    isAdmin ? getAdminOperationsSnapshot() : Promise.resolve(null),
  ]);

  return (
    <OpsDashboardView
      user={user}
      scans={scans}
      developerSystem={developerSystem}
      adminOps={adminOps}
    />
  );
}
