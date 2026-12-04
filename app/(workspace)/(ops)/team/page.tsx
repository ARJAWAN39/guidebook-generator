import AccessRestricted from "@/app/components/AccessRestricted";
import TeamAccessView from "@/app/components/TeamAccessView";
import { getWorkspaceUsers, requireCapability } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { user, allowed } = await requireCapability("users.read", "/team");
  if (!allowed) {
    return (
      <AccessRestricted
        message="Team & Access management is restricted to Administrator and Developer accounts."
        homeHref={defaultHomePath(user.role)}
      />
    );
  }

  const users = (await getWorkspaceUsers(user)) ?? [];
  return <TeamAccessView actor={user} initialUsers={users} />;
}
