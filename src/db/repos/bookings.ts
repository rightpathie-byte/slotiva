// Bookings: the conditional insert against double booking (06-architecture §9.3), reads for slots, schedule and stats.
import { and, asc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { TIME_HOLDING_STATUSES, type BookingSource, type BookingStatus, type PaymentMode } from "../../../shared/types";
import { MINUTE_MS } from "../../core/time";
import type { ScheduleBooking, StatsBooking, StatsReview, TimeWindow } from "../../data/types";
import { chunk, inIds, rawBatch, rowsPerInsert, valuesList } from "../batch";
import type { Db } from "../client";
import { bookingItems, bookings, clients, reviews, type Booking } from "../schema";
import { guardedJobInserts, type PlannedJob } from "./jobs";

const HOLDING = sql.raw(TIME_HOLDING_STATUSES.map((s) => `'${s}'`).join(", "));

export interface NewBookingInput {
  id: string;
  locationId: string;
  clientId: string;
  masterId: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  source: BookingSource;
  totalMinor: number;
  prepayMinor: number;
  paymentMode: PaymentMode;
  cancelDeadlineAt: number;
  holdUntil: number | null;
  idempotencyKey: string;
}

export interface NewBookingItem {
  serviceId: string;
  nameUk: string;
  nameEn: string;
  priceMinor: number;
  durationMin: number;
}

export type CreateBookingResult =
  | { result: "created"; booking: Booking }
  /** Same idempotency key seen before (E7, OV-03): the booking made the first time. */
  | { result: "duplicate"; booking: Booking }
  /** The master's time overlaps another booking (E1): 0 rows inserted → 409 SLOT_TAKEN. */
  | { result: "slot_taken" };

/**
 * Creates a booking with its items and jobs in ONE batch, without a separate "check, then insert" (§9.3):
 * the booking row is inserted only if no time-holding booking of the master overlaps [start − buffer, end + buffer)
 * and the idempotency key is new; items and jobs are inserted only if that row now exists.
 * Working hours, breaks, time off and demo synthetics are checked in code BEFORE this call.
 */
export async function createBooking(
  db: Db,
  tenantId: string,
  b: NewBookingInput,
  items: readonly NewBookingItem[],
  jobs: readonly PlannedJob[],
  opts: { now: number; bufferMin: number },
): Promise<CreateBookingResult> {
  const bufferMs = opts.bufferMin * MINUTE_MS;
  const insertBooking = sql`
    insert into bookings (id, tenant_id, location_id, client_id, master_id, start_at, end_at, status, source,
      total_minor, prepay_minor, payment_mode, cancel_deadline_at, hold_until, client_confirmed_at, late_cancel,
      cancel_reason, idempotency_key, version, created_at, updated_at)
    select ${b.id}, ${tenantId}, ${b.locationId}, ${b.clientId}, ${b.masterId}, ${b.startAt}, ${b.endAt}, ${b.status}, ${b.source},
      ${b.totalMinor}, ${b.prepayMinor}, ${b.paymentMode}, ${b.cancelDeadlineAt}, ${b.holdUntil}, null, 0,
      null, ${b.idempotencyKey}, 1, ${opts.now}, ${opts.now}
    where not exists (
      select 1 from bookings where tenant_id = ${tenantId} and idempotency_key = ${b.idempotencyKey}
    ) and not exists (
      select 1 from bookings
      where tenant_id = ${tenantId} and master_id = ${b.masterId}
        and status in (${HOLDING})
        and (status <> 'pending_payment' or hold_until > ${opts.now})
        and start_at < ${b.endAt + bufferMs}
        and end_at + ${bufferMs} > ${b.startAt}
    )`;

  const inserted = sql`exists (select 1 from bookings where id = ${b.id} and tenant_id = ${tenantId})`;
  const itemCols = ["booking_id", "position", "service_id", "name_uk", "name_en", "price_minor", "duration_min"];
  const itemRows = items.map((i, position) => [b.id, position, i.serviceId, i.nameUk, i.nameEn, i.priceMinor, i.durationMin]);
  const insertItems = chunk(itemRows, rowsPerInsert(itemCols.length, 2)).map(
    (part) => sql`insert into booking_items (${sql.raw(itemCols.join(", "))}) select * from (values ${valuesList(part)}) where ${inserted}`,
  );

  await rawBatch(db, [insertBooking, ...insertItems, ...guardedJobInserts(tenantId, b.id, jobs, inserted, 2)]);

  const row = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.idempotencyKey, b.idempotencyKey)))
    .get();
  if (!row) return { result: "slot_taken" };
  return row.id === b.id ? { result: "created", booking: row } : { result: "duplicate", booking: row };
}

export async function getBooking(db: Db, tenantId: string, bookingId: string): Promise<Booking | null> {
  return (await db.select().from(bookings).where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId))).get()) ?? null;
}

/** The client's future bookings that hold time — the active limit (RU-01). */
export async function activeBookingCount(db: Db, tenantId: string, clientId: string, now: number): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        eq(bookings.clientId, clientId),
        gt(bookings.startAt, now),
        inArray(bookings.status, [...TIME_HOLDING_STATUSES]),
        sql`(${bookings.status} <> 'pending_payment' or ${bookings.holdUntil} > ${now})`,
      ),
    )
    .get();
  return row?.n ?? 0;
}

export interface BusyRow {
  masterId: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  holdUntil: number | null;
}

/** Bookings of these masters overlapping the window with a time-holding status (filter with occupiesTime). */
export async function busyBookings(db: Db, tenantId: string, masterIds: readonly string[], window: TimeWindow): Promise<BusyRow[]> {
  if (masterIds.length === 0) return [];
  return db
    .select({ masterId: bookings.masterId, startAt: bookings.startAt, endAt: bookings.endAt, status: bookings.status, holdUntil: bookings.holdUntil })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        inIds(bookings.masterId, masterIds),
        lt(bookings.startAt, window.to),
        gt(bookings.endAt, window.from),
        inArray(bookings.status, [...TIME_HOLDING_STATUSES]),
      ),
    )
    .all();
}

/** Bookings starting in the window, with client and items — the admin/master schedule. */
export async function scheduleBookings(db: Db, tenantId: string, window: TimeWindow, masterId?: string): Promise<ScheduleBooking[]> {
  const where = and(
    eq(bookings.tenantId, tenantId),
    gte(bookings.startAt, window.from),
    lt(bookings.startAt, window.to),
    masterId ? eq(bookings.masterId, masterId) : undefined,
  );
  const [rows, items] = await db.batch([
    db
      .select({ b: bookings, clientName: clients.name, clientPhone: clients.phone })
      .from(bookings)
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .where(where)
      .orderBy(asc(bookings.startAt)),
    db
      .select({ i: bookingItems })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(where)
      .orderBy(asc(bookingItems.position)),
  ]);
  const itemsOf = new Map<string, ScheduleBooking["items"]>();
  for (const { i } of items) {
    const list = itemsOf.get(i.bookingId) ?? [];
    list.push({ serviceId: i.serviceId, nameUk: i.nameUk, nameEn: i.nameEn, priceMinor: i.priceMinor, durationMin: i.durationMin });
    itemsOf.set(i.bookingId, list);
  }
  return rows.map(({ b, clientName, clientPhone }) => ({
    id: b.id,
    synthetic: false,
    masterId: b.masterId,
    clientId: b.clientId,
    clientName,
    clientPhone,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    source: b.source,
    totalMinor: b.totalMinor,
    prepayMinor: b.prepayMinor,
    version: b.version,
    items: itemsOf.get(b.id) ?? [],
  }));
}

/** Bookings and reviews in the window — raw inputs of core/stats (stage 7). One round trip. */
export async function statsRows(db: Db, tenantId: string, window: TimeWindow): Promise<{ bookings: StatsBooking[]; reviews: StatsReview[] }> {
  const inWindow = and(eq(bookings.tenantId, tenantId), gte(bookings.startAt, window.from), lt(bookings.startAt, window.to));
  const [rows, items, revs] = await db.batch([
    db
      .select({
        id: bookings.id,
        masterId: bookings.masterId,
        clientId: bookings.clientId,
        startAt: bookings.startAt,
        status: bookings.status,
        source: bookings.source,
        totalMinor: bookings.totalMinor,
      })
      .from(bookings)
      .where(inWindow),
    db
      .select({ bookingId: bookingItems.bookingId, serviceId: bookingItems.serviceId })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(inWindow),
    db
      .select({ masterId: reviews.masterId, rating: reviews.rating, createdAt: reviews.createdAt })
      .from(reviews)
      .where(and(eq(reviews.tenantId, tenantId), gte(reviews.createdAt, window.from), lt(reviews.createdAt, window.to))),
  ]);
  const servicesOf = new Map<string, string[]>();
  for (const i of items) servicesOf.set(i.bookingId, [...(servicesOf.get(i.bookingId) ?? []), i.serviceId]);
  return {
    bookings: rows.map((r) => ({ ...r, synthetic: false, serviceIds: servicesOf.get(r.id) ?? [] })),
    reviews: revs,
  };
}

/**
 * Status change with optimistic locking (E21, OV-08): applies only if the row still has `expectedVersion`.
 * Returns false on a version conflict (→ 409 VERSION_CONFLICT) or a missing booking.
 */
export async function updateBookingStatus(
  db: Db,
  tenantId: string,
  bookingId: string,
  expectedVersion: number,
  patch: { status: BookingStatus; lateCancel?: boolean; cancelReason?: string | null },
  now: number,
): Promise<boolean> {
  const row = await db
    .update(bookings)
    .set({
      status: patch.status,
      ...(patch.lateCancel !== undefined ? { lateCancel: patch.lateCancel } : {}),
      ...(patch.cancelReason !== undefined ? { cancelReason: patch.cancelReason } : {}),
      version: sql`${bookings.version} + 1`,
      updatedAt: now,
    })
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId), eq(bookings.version, expectedVersion)))
    .returning({ id: bookings.id })
    .get();
  return row !== undefined;
}
