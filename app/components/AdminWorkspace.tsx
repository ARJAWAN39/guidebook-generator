"use client";

import RoleControlCenter, { type UserScanItem } from "./RoleControlCenter";
import type { AuthUser } from "./AuthModal";

export type AdminScanItem = UserScanItem;

interface AdminWorkspaceProps {
  user: AuthUser;
  scans: AdminScanItem[];
  onCreateGuidebook: () => void;
  onOpenScan: (scan: AdminScanItem) => void;
  onManageUsers?: () => void;
}

export default function AdminWorkspace({
  user,
  scans,
  onCreateGuidebook,
  onOpenScan,
  onManageUsers,
}: AdminWorkspaceProps) {
  return (
    <RoleControlCenter
      user={user}
      scans={scans}
      guidebookCount={scans.length}
      workerBusy={false}
      onManageUsers={onManageUsers}
      onOpenGuidebooks={onCreateGuidebook}
      onOpenScan={onOpenScan}
      onRestartWorker={() => {}}
    />
  );
}
