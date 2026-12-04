import AccessRestricted from "@/app/components/AccessRestricted";
import ActivityLogView from "@/app/components/ActivityLogView";
import { getWorkspaceAuditEvents, requireCapability } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const { user, allowed } = await requireCapability("audit.read", "/activity");
  if (!allowed) {
    return (
      <AccessRestricted
        message="Workspace Activity Logs are restricted to Developer accounts."
        homeHref={defaultHomePath(user.role)}
      />
    );
  }

  const events = (await getWorkspaceAuditEvents(user, 250)) ?? [];
  return <ActivityLogView events={events} />;
}
