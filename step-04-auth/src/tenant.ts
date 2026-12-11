/**
 * Who is calling: resolved once per request from the verified access token
 * (user and company) and the membership table (role). Tools receive this
 * object; no tool ever takes a user or company id as input.
 */
export type Role = "admin" | "member";

export interface Identity {
  userId: string;
  orgId: string;
  role: Role;
}

export function slugFor(userId: string): string {
  return `personal-${userId.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

export async function firstOrganizationOf(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT organizationId FROM member WHERE userId = ? ORDER BY createdAt LIMIT 1")
    .bind(userId)
    .first<{ organizationId: string }>();
  return row?.organizationId ?? null;
}

/** The user's CURRENT role in the company, read from the database on every request. */
export async function currentRole(db: D1Database, userId: string, orgId: string): Promise<Role | null> {
  const row = await db
    .prepare("SELECT role FROM member WHERE userId = ? AND organizationId = ?")
    .bind(userId, orgId)
    .first<{ role: string }>();
  if (!row) return null;
  return row.role.split(",").map((r) => r.trim()).includes("admin") ? "admin" : "member";
}

export async function companyMembers(db: D1Database, orgId: string) {
  const { results } = await db
    .prepare(
      `SELECT u.name AS name, u.email AS email, m.role AS role, m.createdAt AS joinedAt
       FROM member m JOIN user u ON u.id = m.userId
       WHERE m.organizationId = ? ORDER BY m.createdAt`,
    )
    .bind(orgId)
    .all<{ name: string; email: string; role: string; joinedAt: string | number }>();
  return results.map((r) => ({ name: r.name, email: r.email, role: r.role, joinedAt: String(r.joinedAt) }));
}

/** KV key prefix for one user's notes inside one company. */
export function notesPrefix(identity: Identity): string {
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}
