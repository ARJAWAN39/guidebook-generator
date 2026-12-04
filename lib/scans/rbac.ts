import type { DashboardRole, DashboardUser } from "./db";

export const DASHBOARD_ROLES = ["web_designer", "admin", "developer"] as const satisfies readonly DashboardRole[];

export const ROLE_LABELS: Record<DashboardRole, string> = {
  web_designer: "Web Designer",
  admin: "Admin",
  developer: "Developer",
};

export const CAPABILITIES = [
  "scan.create",
  "scan.read.own",
  "scan.read.all",
  "scan.modify.own",
  "scan.modify.all",
  "scan.fast_clone",
  "scan.diagnostics.read",
  "users.read",
  "users.manage.standard",
  "users.manage.developer",
  "audit.read",
  "worker.read",
  "worker.restart",
  "infrastructure.read",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

const ROLE_CAPABILITIES: Record<DashboardRole, ReadonlySet<Capability>> = {
  web_designer: new Set(["scan.create", "scan.read.own", "scan.modify.own"]),
  admin: new Set([
    "scan.create",
    "scan.read.own",
    "scan.read.all",
    "scan.modify.own",
    "scan.modify.all",
    "scan.fast_clone",
    "users.read",
    "users.manage.standard",
  ]),
  developer: new Set(CAPABILITIES),
};

export function hasCapability(
  user: Pick<DashboardUser, "role"> | undefined,
  capability: Capability,
): boolean {
  return Boolean(user && ROLE_CAPABILITIES[user.role].has(capability));
}

export function isRole(value: unknown): value is DashboardRole {
  return typeof value === "string" && (DASHBOARD_ROLES as readonly string[]).includes(value);
}

export function canManageUsers(user: DashboardUser | undefined): boolean {
  return hasCapability(user, "users.manage.standard");
}

export function isDeveloper(user: DashboardUser | undefined): boolean {
  return hasCapability(user, "worker.restart");
}

export function canAssignRole(actor: DashboardUser, role: DashboardRole): boolean {
  return actor.role === "developer" || (actor.role === "admin" && role !== "developer");
}
