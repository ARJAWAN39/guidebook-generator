import type { ReactNode } from "react";
import Header from "@/app/components/Header";
import WorkspaceMotionEngine from "@/app/components/WorkspaceMotionEngine";
import { getCurrentUser, getWorkspaceScans } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  const scans = user ? await getWorkspaceScans(user).catch(() => []) : [];

  return (
    <main className="workspace-shell" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", position: "relative", overflowX: "clip" }}>
      <WorkspaceMotionEngine />
      <Header user={user} scanCount={scans.length} />
      <div className="workspace-frame session-workspace">{children}</div>
    </main>
  );
}
