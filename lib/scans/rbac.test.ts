import { describe, expect, it } from "vitest";
import { canAssignRole, hasCapability } from "./rbac";
import type { DashboardRole, DashboardUser } from "./db";

function user(role: DashboardRole): DashboardUser {
  return { id: `${role}-id`, username: role, role };
}

describe("role capabilities", () => {
  it("limits web designers to their own guidebooks without ops, fast clone, or technical diagnostics", () => {
    const designer = user("web_designer");
    expect(hasCapability(designer, "scan.create")).toBe(true);
    expect(hasCapability(designer, "scan.read.own")).toBe(true);
    expect(hasCapability(designer, "scan.modify.own")).toBe(true);
    expect(hasCapability(designer, "scan.read.all")).toBe(false);
    expect(hasCapability(designer, "scan.fast_clone")).toBe(false);
    expect(hasCapability(designer, "scan.diagnostics.read")).toBe(false);
    expect(hasCapability(designer, "users.read")).toBe(false);
    expect(hasCapability(designer, "audit.read")).toBe(false);
    expect(hasCapability(designer, "infrastructure.read")).toBe(false);
    expect(hasCapability(designer, "worker.restart")).toBe(false);
  });

  it("lets admins operate workspace handovers and team without audit, infrastructure, or developer diagnostics", () => {
    const admin = user("admin");
    expect(hasCapability(admin, "scan.read.all")).toBe(true);
    expect(hasCapability(admin, "scan.modify.all")).toBe(true);
    expect(hasCapability(admin, "scan.fast_clone")).toBe(true);
    expect(hasCapability(admin, "users.manage.standard")).toBe(true);
    expect(hasCapability(admin, "audit.read")).toBe(false);
    expect(hasCapability(admin, "users.manage.developer")).toBe(false);
    expect(hasCapability(admin, "scan.diagnostics.read")).toBe(false);
    expect(hasCapability(admin, "infrastructure.read")).toBe(false);
    expect(hasCapability(admin, "worker.read")).toBe(false);
    expect(hasCapability(admin, "worker.restart")).toBe(false);
  });

  it("gives developers full audit, infrastructure, diagnostics, and developer-account capabilities", () => {
    const developer = user("developer");
    expect(hasCapability(developer, "users.manage.developer")).toBe(true);
    expect(hasCapability(developer, "audit.read")).toBe(true);
    expect(hasCapability(developer, "scan.diagnostics.read")).toBe(true);
    expect(hasCapability(developer, "scan.fast_clone")).toBe(true);
    expect(hasCapability(developer, "worker.read")).toBe(true);
    expect(hasCapability(developer, "worker.restart")).toBe(true);
    expect(hasCapability(developer, "infrastructure.read")).toBe(true);
  });

  it("prevents admins from assigning the developer role", () => {
    expect(canAssignRole(user("admin"), "developer")).toBe(false);
    expect(canAssignRole(user("admin"), "admin")).toBe(true);
    expect(canAssignRole(user("admin"), "web_designer")).toBe(true);
    expect(canAssignRole(user("developer"), "developer")).toBe(true);
  });
});
