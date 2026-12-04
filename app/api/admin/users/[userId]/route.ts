import { NextResponse } from "next/server";
import { deleteUserAccount, listUsers, recordAuditEvent, setRecoveryCode, updateUserAccess } from "@/lib/scans/db";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { canAssignRole, canManageUsers, isRole } from "@/lib/scans/rbac";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/scans/recovery";
import { getRequestUser } from "@/lib/scans/session";
import { isValidUuid } from "@/lib/scans/snapshot";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const actor = await getRequestUser(request);
  if (!actor || !canManageUsers(actor)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { userId } = await params;
  if (!isValidUuid(userId)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  if (userId === actor.id) return NextResponse.json({ error: "You cannot change your own access level" }, { status: 400 });

  const allUsers = await listUsers();
  const target = allUsers.find((user) => user.id === userId);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (actor.role !== "developer" && target.role === "developer") {
    return NextResponse.json({ error: "Only a Developer can change Developer access" }, { status: 403 });
  }

  try {
    const body = await readJsonBody<{ role?: unknown; active?: unknown; resetRecoveryKey?: unknown }>(request, 2 * 1024);

    if (body.resetRecoveryKey === true) {
      if (!target.active) {
        return NextResponse.json({ error: "Restore this account before issuing a recovery key" }, { status: 400 });
      }
      const recoveryCode = generateRecoveryCode();
      await setRecoveryCode(userId, await hashRecoveryCode(recoveryCode), { revokeSessions: true });
      await recordAuditEvent({
        actor,
        action: "user.recovery_reset",
        targetType: "user",
        targetId: userId,
        metadata: { username: target.username, sessionsRevoked: true },
      });
      return NextResponse.json({ ok: true, recoveryCode });
    }

    const fields: { role?: typeof target.role; active?: boolean } = {};
    if (body.role !== undefined) {
      if (!isRole(body.role) || !canAssignRole(actor, body.role)) {
        return NextResponse.json({ error: "You cannot assign that role" }, { status: 403 });
      }
      fields.role = body.role;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== "boolean") {
        return NextResponse.json({ error: "Active must be true or false" }, { status: 400 });
      }
      fields.active = body.active;
    }
    if (Object.keys(fields).length === 0) {
      return NextResponse.json({ error: "No access changes supplied" }, { status: 400 });
    }

    // Prevent disabling or demoting the last remaining active elevated operator
    const removesPrivilege =
      (fields.active === false && target.active) ||
      (fields.role !== undefined && fields.role !== target.role);

    if (removesPrivilege && target.role === "developer" && target.active) {
      const otherActiveDevs = allUsers.filter((u) => u.id !== target.id && u.role === "developer" && u.active);
      if (otherActiveDevs.length === 0) {
        return NextResponse.json({ error: "Cannot disable or demote the last active Developer account" }, { status: 400 });
      }
    }

    const user = await updateUserAccess(userId, fields);
    await recordAuditEvent({
      actor,
      action:
        fields.role && fields.active !== undefined
          ? "user.access_updated"
          : fields.role
            ? "user.role_changed"
            : fields.active
              ? "user.enabled"
              : "user.disabled",
      targetType: "user",
      targetId: userId,
      metadata: {
        username: target.username,
        previousRole: target.role,
        sessionsRevoked: fields.active === false || fields.role !== undefined,
        ...fields,
      },
    });
    return NextResponse.json({ user });
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Unable to update user access" }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const actor = await getRequestUser(request);
  if (!actor || !canManageUsers(actor)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { userId } = await params;
  if (!isValidUuid(userId)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  if (userId === actor.id) return NextResponse.json({ error: "You cannot remove your own account" }, { status: 400 });

  const allUsers = await listUsers();
  const target = allUsers.find((user) => user.id === userId);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (actor.role !== "developer" && target.role === "developer") {
    return NextResponse.json({ error: "Only a Developer can remove a Developer account" }, { status: 403 });
  }
  if (target.role === "developer") {
    const otherActiveDevs = allUsers.filter((u) => u.id !== target.id && u.role === "developer" && u.active);
    if (otherActiveDevs.length === 0) {
      return NextResponse.json({ error: "Cannot remove the last active Developer account" }, { status: 400 });
    }
  }

  try {
    const deleted = await deleteUserAccount(userId);
    if (!deleted) return NextResponse.json({ error: "User not found" }, { status: 404 });

    await recordAuditEvent({
      actor,
      action: "user.deleted",
      targetType: "user",
      targetId: userId,
      metadata: { username: target.username, role: target.role, active: target.active },
    });
    return NextResponse.json({ ok: true, deletedId: userId });
  } catch (error) {
    console.error("Unable to remove user account", error);
    return NextResponse.json({ error: "Unable to remove user account" }, { status: 500 });
  }
}
