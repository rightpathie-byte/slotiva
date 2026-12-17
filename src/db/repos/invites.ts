// Invite links for admins and masters (A-12).
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Role } from "../../../shared/types";
import { randomToken } from "../../core/crypto";
import type { Db } from "../client";
import { invites, type Invite } from "../schema";

export async function createInvite(db: Db, tenantId: string, input: { role: Role; masterId: string | null; expiresAt: number }): Promise<Invite> {
  return db
    .insert(invites)
    .values({ token: randomToken(16), tenantId, role: input.role, masterId: input.masterId, expiresAt: input.expiresAt, usedAt: null })
    .returning()
    .get();
}

export async function listInvites(db: Db, tenantId: string, now: number): Promise<Invite[]> {
  return db
    .select()
    .from(invites)
    .where(and(eq(invites.tenantId, tenantId), isNull(invites.usedAt), gt(invites.expiresAt, now)))
    .all();
}

/** Tenant resolution by invite, without using it up: is the link good at all? */
export async function findInvite(db: Db, token: string, now: number): Promise<Invite | null> {
  return (await db.select().from(invites).where(and(eq(invites.token, token), isNull(invites.usedAt), gt(invites.expiresAt, now))).get()) ?? null;
}

/**
 * Tenant resolution by invite: the token itself says which tenant it belongs to (no tenantId yet).
 * Marks the invite used atomically; null if unknown, used or expired.
 */
export async function redeemInvite(db: Db, token: string, now: number): Promise<Invite | null> {
  return (
    (await db
      .update(invites)
      .set({ usedAt: now })
      .where(and(eq(invites.token, token), isNull(invites.usedAt), gt(invites.expiresAt, now)))
      .returning()
      .get()) ?? null
  );
}
