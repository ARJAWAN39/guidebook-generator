import { NextResponse } from "next/server";
import { createUser, listUsers, recordAuditEvent } from "@/lib/scans/db";
import { hashPassword } from "@/lib/scans/crypto";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, USERNAME_PATTERN } from "@/lib/scans/auth-input";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/scans/recovery";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { canAssignRole, canManageUsers, isRole } from "@/lib/scans/rbac";
import { getRequestUser } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await getRequestUser(request);
  if (!actor || !canManageUsers(actor)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const all = await listUsers();
  const users = actor.role === "developer" ? all : all.filter((u) => u.role !== "developer");
  return NextResponse.json({ users }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const actor = await getRequestUser(request);
  if (!actor || !canManageUsers(actor)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const { username, password, role } = await readJsonBody<{ username?: string; password?: string; role?: unknown }>(request, 2 * 1024);
    const normalizedUsername = username?.trim().toLowerCase() || "";
    if (!USERNAME_PATTERN.test(normalizedUsername) || !password || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json({ error: "Username or password does not meet the required security rules" }, { status: 400 });
    }
    const assignedRole = role === undefined ? "web_designer" : role;
    if (!isRole(assignedRole) || !canAssignRole(actor, assignedRole)) {
      return NextResponse.json({ error: "You cannot assign that role" }, { status: 403 });
    }
    const recoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryCodeHash] = await Promise.all([hashPassword(password), hashRecoveryCode(recoveryCode)]);
    const user = await createUser(normalizedUsername, passwordHash, assignedRole, recoveryCodeHash);
    await recordAuditEvent({
      actor,
      action: "user.created",
      targetType: "user",
      targetId: user.id,
      metadata: { username: user.username, role: user.role },
    });
    return NextResponse.json({ user, recoveryCode }, { status: 201 });
  } catch (error) {
    if (error instanceof HttpBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    const message = error instanceof Error ? error.message : "Unable to create user";
    return NextResponse.json({ error: /unique|duplicate/i.test(message) ? "That username is already in use" : "Unable to create user" }, { status: /unique|duplicate/i.test(message) ? 409 : 500 });
  }
}
