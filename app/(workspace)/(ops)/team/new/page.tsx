import AccessRestricted from "@/app/components/AccessRestricted";
import TeamMemberCreateForm from "@/app/components/TeamMemberCreateForm";
import { requireCapability } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function NewTeamMemberPage() {
  const { user, allowed } = await requireCapability("users.manage.standard", "/team/new");
  if (!allowed) {
    return (
      <AccessRestricted
        message="Only Administrator and Developer accounts can add new team members."
        homeHref={defaultHomePath(user.role)}
      />
    );
  }

  return <TeamMemberCreateForm actor={user} />;
}
