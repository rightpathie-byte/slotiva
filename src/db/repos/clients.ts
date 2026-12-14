// Salon clients: a Telegram user inside one tenant, or a "phone" client added by the admin.
import { and, eq, sql } from "drizzle-orm";
import { newId } from "../../core/ids";
import type { Db } from "../client";
import { clients, type Client } from "../schema";

export async function getClient(db: Db, tenantId: string, clientId: string): Promise<Client | null> {
  return (await db.select().from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId))).get()) ?? null;
}

export async function findClientByTg(db: Db, tenantId: string, tgId: number): Promise<Client | null> {
  return (await db.select().from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.tgId, tgId))).get()) ?? null;
}

/** The tenant's client for a Telegram user, created on first need. One round trip; safe to call concurrently. */
export async function ensureClientForTg(db: Db, tenantId: string, input: { tgId: number; name: string; phone: string | null; now: number }): Promise<Client> {
  const [, rows] = await db.batch([
    db
      .insert(clients)
      .values({
        id: newId(),
        tenantId,
        tgId: input.tgId,
        name: input.name,
        phone: input.phone,
        noShowCount: 0,
        lateCancelCount: 0,
        blocked: false,
        createdAt: input.now,
      })
      .onConflictDoNothing(),
    db.select().from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.tgId, input.tgId))).limit(1),
  ]);
  const row = rows[0];
  if (!row) throw new Error("ensureClientForTg: row missing after insert");
  return row;
}

/** A client without Telegram (admin books by phone, A-03). */
export async function createPhoneClient(db: Db, tenantId: string, input: { name: string; phone: string; now: number }): Promise<Client> {
  const id = newId();
  const row = await db
    .insert(clients)
    .values({ id, tenantId, tgId: null, name: input.name, phone: input.phone, noShowCount: 0, lateCancelCount: 0, blocked: false, createdAt: input.now })
    .returning()
    .get();
  return row;
}

export async function findClientsByPhone(db: Db, tenantId: string, phone: string): Promise<Client[]> {
  return db.select().from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.phone, phone))).all();
}

export async function setClientBlocked(db: Db, tenantId: string, clientId: string, blocked: boolean): Promise<void> {
  await db.update(clients).set({ blocked }).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)));
}

/** Statement (for a batch): +1 no-show and/or +1 late cancellation. */
export function bumpClientCounters(db: Db, tenantId: string, clientId: string, delta: { noShow?: number; lateCancel?: number }) {
  return db
    .update(clients)
    .set({
      noShowCount: sql`${clients.noShowCount} + ${delta.noShow ?? 0}`,
      lateCancelCount: sql`${clients.lateCancelCount} + ${delta.lateCancel ?? 0}`,
    })
    .where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)));
}

export async function setClientName(db: Db, tenantId: string, clientId: string, name: string): Promise<void> {
  await db.update(clients).set({ name }).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)));
}
