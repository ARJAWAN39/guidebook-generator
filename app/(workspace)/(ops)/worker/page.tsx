import AccessRestricted from "@/app/components/AccessRestricted";
import WorkerEngineView from "@/app/components/WorkerEngineView";
import { requireCapability } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function WorkerPage() {
  const { user, allowed } = await requireCapability("worker.read", "/worker");
  if (!allowed) {
    return (
      <AccessRestricted
        message="Worker Engine status and restart controls are restricted to Developer accounts."
        homeHref={defaultHomePath(user.role)}
      />
    );
  }

  return <WorkerEngineView />;
}
