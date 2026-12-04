import AccessRestricted from "@/app/components/AccessRestricted";
import Header from "@/app/components/Header";
import { requireCapability, resolveShortcutTarget } from "@/lib/scans/dal";
import { defaultHomePath } from "@/lib/scans/snapshot";

export const dynamic = "force-dynamic";

export default async function UnderstandingShortcutPage() {
  const { user, allowed } = await requireCapability("scan.diagnostics.read", "/understanding");
  if (!allowed) {
    return (
      <main className="workspace-shell" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        <Header user={user} />
        <div className="workspace-frame session-workspace">
          <AccessRestricted
            message="System Understanding diagnostics are restricted to Developer accounts."
            homeHref={defaultHomePath(user.role)}
          />
        </div>
      </main>
    );
  }
  return resolveShortcutTarget("understanding");
}
