// Salon clients: a Telegram user inside one tenant, or a "phone" client added by the admin.
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { newId } from "../../core/ids";
import type { BookingStatus } from "../../../shared/types";
import { inIds } from "../batch";
import type { Db } from "../client";
import { bookings, clients, reviews, users, type Client } from "../schema";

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

export async function setClientPhone(db: Db, tenantId: string, clientId: string, phone: string): Promise<void> {
  await db.update(clients).set({ phone }).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)));
}

export async function resetClientCounters(db: Db, tenantId: string, clientId: string): Promise<void> {
  await db.update(clients).set({ noShowCount: 0, lateCancelCount: 0 }).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)));
}

/** Which of these clients the bot can write to (Telegram account, bot not blocked). */
export async function telegramClientIds(db: Db, tenantId: string, ids: readonly string[]): Promise<Set<string>> {
  const rows = await db
    .select({ id: clients.id })
    .from(clients)
    .innerJoin(users, eq(users.tgId, clients.tgId))
    .where(and(eq(clients.tenantId, tenantId), eq(users.botBlocked, false), inIds(clients.id, [...new Set(ids)])))
    .all();
  return new Set(rows.map((r) => r.id));
}

export interface ClientCardRows {
  botBlocked: boolean;
  spentMinor: number;
  bookings: { id: string; startAt: number; status: BookingStatus; masterId: string; totalMinor: number }[];
  reviews: { id: string; rating: number; comment: string | null; createdAt: number; masterId: string }[];
}

/** Everything the client card shows besides ClientRow (A-12). One round trip. */
export async function clientCardRows(db: Db, tenantId: string, clientId: string, limit = 50): Promise<ClientCardRows> {
  const own = and(eq(bookings.tenantId, tenantId), eq(bookings.clientId, clientId));
  const [who, sum, list, revs] = await db.batch([
    db.select({ botBlocked: users.botBlocked }).from(clients).innerJoin(users, eq(users.tgId, clients.tgId)).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId))),
    db.select({ spent: sql<number>`coalesce(sum(${bookings.totalMinor}), 0)` }).from(bookings).where(and(own, eq(bookings.status, "completed"))),
    db
      .select({ id: bookings.id, startAt: bookings.startAt, status: bookings.status, masterId: bookings.masterId, totalMinor: bookings.totalMinor })
      .from(bookings)
      .where(own)
      .orderBy(desc(bookings.startAt))
      .limit(limit),
    db
      .select({ id: reviews.id, rating: reviews.rating, comment: reviews.comment, createdAt: reviews.createdAt, masterId: reviews.masterId })
      .from(reviews)
      .where(and(eq(reviews.tenantId, tenantId), eq(reviews.clientId, clientId)))
      .orderBy(desc(reviews.createdAt))
      .limit(limit),
  ]);
  return { botBlocked: who[0]?.botBlocked ?? false, spentMinor: Number(sum[0]?.spent ?? 0), bookings: list, reviews: revs };
}

export interface ClientRow {
  id: string;
  name: string;
  phone: string | null;
  tgId: number | null;
  username: string | null;
  visits: number;
  noShows: number;
  lateCancels: number;
  blocked: boolean;
}

const visitsSql = sql<number>`(select count(*) from bookings b where b.tenant_id = ${clients.tenantId} and b.client_id = ${clients.id} and b.status = 'completed')`;

const clientRowFields = {
  id: clients.id,
  name: clients.name,
  phone: clients.phone,
  tgId: clients.tgId,
  username: users.username,
  visits: visitsSql,
  noShows: clients.noShowCount,
  lateCancels: clients.lateCancelCount,
  blocked: clients.blocked,
};

/** SQLite ignores letter case only for Latin: try Cyrillic as typed, in lower case and capitalized. */
function nameVariants(text: string): string[] {
  const lower = text.toLowerCase();
  return [...new Set([text, lower, lower.replace(/(^|\s)\S/g, (c) => c.toUpperCase())])];
}

/** Admin search by name or phone (digits match anywhere in the phone). Empty query: the newest clients. */
export async function searchClients(db: Db, tenantId: string, q: string, limit = 30): Promise<ClientRow[]> {
  const text = q.trim().replace(/[%_\\]/g, "");
  const digits = text.replace(/\D/g, "");
  const match = text
    ? or(
        ...nameVariants(text).map((v) => like(clients.name, `%${v}%`)),
        digits.length >= 3 ? like(clients.phone, `%${digits}%`) : undefined,
      )
    : undefined;
  return db
    .select(clientRowFields)
    .from(clients)
    .leftJoin(users, eq(users.tgId, clients.tgId))
    .where(and(eq(clients.tenantId, tenantId), match))
    .orderBy(desc(clients.createdAt))
    .limit(limit)
    .all();
}

export async function clientRow(db: Db, tenantId: string, clientId: string): Promise<ClientRow | null> {
  return (
    (await db
      .select(clientRowFields)
      .from(clients)
      .leftJoin(users, eq(users.tgId, clients.tgId))
      .where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId)))
      .get()) ?? null
  );
}
