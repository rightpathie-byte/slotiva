// Bookings: the conditional insert against double booking (06-architecture §9.3), reads for slots, schedule and stats.
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { TIME_HOLDING_STATUSES, type BookingSource, type BookingStatus, type PaymentMode } from "../../../shared/types";
import { BOOKING_TIME_JOBS } from "../../core/jobs";
import { newId } from "../../core/ids";
import { MINUTE_MS } from "../../core/time";
import type { ScheduleBooking, StatsBooking, StatsReview, TimeWindow } from "../../data/types";
import { chunk, inIds, rawBatch, rowsPerInsert, valuesList } from "../batch";
import type { Db } from "../client";
import { bookingItems, bookings, clients, payments, reviews, type Booking, type BookingItem } from "../schema";
import { guardedJobInserts, type PlannedJob } from "./jobs";
import { requestRefund } from "./payments";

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
  const [rows, items, revs, paid] = await db.batch([
    db
      .select({
        id: bookings.id,
        masterId: bookings.masterId,
        clientId: bookings.clientId,
        startAt: bookings.startAt,
        endAt: bookings.endAt,
        status: bookings.status,
        holdUntil: bookings.holdUntil,
        source: bookings.source,
        totalMinor: bookings.totalMinor,
      })
      .from(bookings)
      .where(inWindow),
    db
      .select({ bookingId: bookingItems.bookingId, serviceId: bookingItems.serviceId, nameUk: bookingItems.nameUk, nameEn: bookingItems.nameEn })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(inWindow),
    db
      .select({ masterId: reviews.masterId, rating: reviews.rating, createdAt: reviews.createdAt })
      .from(reviews)
      .where(and(eq(reviews.tenantId, tenantId), gte(reviews.createdAt, window.from), lt(reviews.createdAt, window.to))),
    db
      .select({ bookingId: payments.bookingId, minor: sql<number>`sum(${payments.amountMinor} - ${payments.refundedMinor})` })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(and(inWindow, eq(payments.status, "success")))
      .groupBy(payments.bookingId),
  ]);
  const servicesOf = new Map<string, StatsBooking["services"]>();
  for (const i of items) {
    const list = servicesOf.get(i.bookingId) ?? [];
    list.push({ id: i.serviceId, name: { uk: i.nameUk, en: i.nameEn } });
    servicesOf.set(i.bookingId, list);
  }
  const paidOf = new Map(paid.map((p) => [p.bookingId, Number(p.minor)]));
  return {
    bookings: rows.map((r) => ({ ...r, synthetic: false, paidMinor: paidOf.get(r.id) ?? 0, services: servicesOf.get(r.id) ?? [] })),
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

/** The booking made earlier with this idempotency key (E7), if any. */
export async function findBookingByIdempotencyKey(db: Db, tenantId: string, key: string): Promise<Booking | null> {
  return (await db.select().from(bookings).where(and(eq(bookings.tenantId, tenantId), eq(bookings.idempotencyKey, key))).get()) ?? null;
}

/**
 * Tenant resolution for the signed .ics link (GET /ics/:id): the request has no initData, the HMAC of the id
 * proves access. Returns the booking with its tenantId; everything after this is tenant-scoped again.
 */
export async function findBookingForIcs(db: Db, bookingId: string): Promise<Booking | null> {
  return (await db.select().from(bookings).where(eq(bookings.id, bookingId)).get()) ?? null;
}

/** Items of these bookings (booking_items has no tenant_id: scoped through the parent booking). */
export async function bookingItemsFor(db: Db, tenantId: string, bookingIds: readonly string[]): Promise<Map<string, BookingItem[]>> {
  const out = new Map<string, BookingItem[]>();
  if (bookingIds.length === 0) return out;
  const rows = await db
    .select({ i: bookingItems })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .where(and(eq(bookings.tenantId, tenantId), inIds(bookingItems.bookingId, bookingIds)))
    .orderBy(asc(bookingItems.position))
    .all();
  for (const { i } of rows) out.set(i.bookingId, [...(out.get(i.bookingId) ?? []), i]);
  return out;
}

/** SQL: the booking still holds time and has not ended — "upcoming" on S-MY. */
function upcomingCondition(now: number) {
  return sql`(${bookings.status} in (${HOLDING}) and ${bookings.endAt} > ${now} and (${bookings.status} <> 'pending_payment' or ${bookings.holdUntil} > ${now}))`;
}

/** The client's bookings for S-MY: upcoming (soonest first) or past (latest first, incl. cancelled). */
export async function clientBookings(db: Db, tenantId: string, clientId: string, tab: "upcoming" | "past", now: number, limit = 50): Promise<Booking[]> {
  const upcoming = upcomingCondition(now);
  return db
    .select()
    .from(bookings)
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.clientId, clientId), tab === "upcoming" ? upcoming : sql`not ${upcoming}`))
    .orderBy(tab === "upcoming" ? asc(bookings.startAt) : desc(bookings.startAt))
    .limit(limit)
    .all();
}

export interface MoveTo {
  masterId: string;
  startAt: number;
  endAt: number;
  cancelDeadlineAt: number;
}

/**
 * Moves a booking in ONE batch, like createBooking (§9.3): the row changes only if it still has `expectedVersion`
 * and no OTHER time-holding booking of the target master overlaps the new time ± buffer (OV-04: overlapping only
 * itself is fine). In the same batch, guarded by "the move happened": reminder/review jobs are re-planned (E14) —
 * kinds in `jobs` are reset to pending at the new time, the other time-bound kinds are cancelled.
 * false = nothing changed (slot taken or version conflict — the caller tells which).
 */
export async function rescheduleBooking(
  db: Db,
  tenantId: string,
  bookingId: string,
  expectedVersion: number,
  to: MoveTo,
  jobs: readonly PlannedJob[],
  opts: { now: number; bufferMin: number },
): Promise<boolean> {
  const bufferMs = opts.bufferMin * MINUTE_MS;
  const update = sql`
    update bookings set master_id = ${to.masterId}, start_at = ${to.startAt}, end_at = ${to.endAt},
      cancel_deadline_at = ${to.cancelDeadlineAt}, client_confirmed_at = null, version = version + 1, updated_at = ${opts.now}
    where tenant_id = ${tenantId} and id = ${bookingId} and version = ${expectedVersion}
      and not exists (
        select 1 from bookings o
        where o.tenant_id = ${tenantId} and o.master_id = ${to.masterId} and o.id <> ${bookingId}
          and o.status in (${HOLDING})
          and (o.status <> 'pending_payment' or o.hold_until > ${opts.now})
          and o.start_at < ${to.endAt + bufferMs}
          and o.end_at + ${bufferMs} > ${to.startAt}
      )`;
  const moved = sql`exists (select 1 from bookings where tenant_id = ${tenantId} and id = ${bookingId}
    and version = ${expectedVersion + 1} and start_at = ${to.startAt} and master_id = ${to.masterId} and updated_at = ${opts.now})`;
  const keep = jobs.map((j) => j.kind);
  const dropKinds = BOOKING_TIME_JOBS.filter((k) => !keep.includes(k));
  const statements = [update];
  if (dropKinds.length > 0) {
    statements.push(sql`update scheduled_jobs set status = 'cancelled'
      where tenant_id = ${tenantId} and ref_id = ${bookingId} and status = 'pending'
        and kind in (select value from json_each(${JSON.stringify(dropKinds)})) and ${moved}`);
  }
  for (const j of jobs) {
    statements.push(sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
      select ${newId()}, ${tenantId}, ${j.kind}, ${bookingId}, ${j.runAt}, 'pending', 0 where ${moved}
      on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0`);
  }
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

export interface CancelChange {
  status: BookingStatus;
  lateCancel: boolean;
  /** +1 to the client's late_cancel_count, or 0. */
  lateCancelDelta: 0 | 1;
  /** > 0: what was paid online goes back (07-payments §8). */
  refundMinor: number;
}

/**
 * Cancels in ONE batch: status (only from `expectedVersion`), the client's late-cancel counter, the refund request
 * and the pending jobs — all but the first only if the status change happened. false = version conflict / already changed.
 */
export async function cancelBooking(
  db: Db,
  tenantId: string,
  booking: Pick<Booking, "id" | "clientId" | "version">,
  change: CancelChange,
  now: number,
): Promise<boolean> {
  const update = sql`update bookings set status = ${change.status}, late_cancel = ${change.lateCancel ? 1 : 0},
      version = version + 1, updated_at = ${now}
    where tenant_id = ${tenantId} and id = ${booking.id} and version = ${booking.version}`;
  const done = sql`exists (select 1 from bookings where tenant_id = ${tenantId} and id = ${booking.id}
    and version = ${booking.version + 1} and status = ${change.status} and updated_at = ${now})`;
  const statements = [update];
  if (change.lateCancelDelta > 0) {
    statements.push(sql`update clients set late_cancel_count = late_cancel_count + ${change.lateCancelDelta}
      where tenant_id = ${tenantId} and id = ${booking.clientId} and ${done}`);
  }
  if (change.refundMinor > 0) statements.push(requestRefund(tenantId, booking.id, done, now));
  statements.push(sql`update scheduled_jobs set status = 'cancelled'
    where tenant_id = ${tenantId} and ref_id = ${booking.id} and status = 'pending' and ${done}`);
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/**
 * «Прийшов» / «Не прийшов» in ONE batch: the status (only from `booking.version`) and, if it changed, the client's
 * no-show counter. false = version conflict.
 */
export async function markAttendance(
  db: Db,
  tenantId: string,
  booking: Pick<Booking, "id" | "clientId" | "version">,
  status: "completed" | "no_show",
  noShowDelta: -1 | 0 | 1,
  now: number,
): Promise<boolean> {
  const update = sql`update bookings set status = ${status}, version = version + 1, updated_at = ${now}
    where tenant_id = ${tenantId} and id = ${booking.id} and version = ${booking.version}`;
  const done = sql`exists (select 1 from bookings where tenant_id = ${tenantId} and id = ${booking.id}
    and version = ${booking.version + 1} and status = ${status} and updated_at = ${now})`;
  const statements = [update];
  if (noShowDelta !== 0) {
    statements.push(sql`update clients set no_show_count = max(0, no_show_count + ${noShowDelta})
      where tenant_id = ${tenantId} and id = ${booking.clientId} and ${done}`);
  }
  if (status === "no_show") {
    // No review request after a no-show (JB-08).
    statements.push(sql`update scheduled_jobs set status = 'cancelled'
      where tenant_id = ${tenantId} and ref_id = ${booking.id} and status = 'pending' and kind = 'review' and ${done}`);
  }
  if (noShowDelta < 0) {
    // «Не прийшов» was a mistake: the client is asked for a review after all.
    statements.push(sql`update scheduled_jobs set status = 'pending'
      where tenant_id = ${tenantId} and ref_id = ${booking.id} and status = 'cancelled' and kind = 'review' and ${done}`);
  }
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/** «Підтверджую» under the reminder (F-C4). The version stays: nothing the admin is editing has changed. */
export async function confirmByClient(db: Db, tenantId: string, bookingId: string, now: number): Promise<void> {
  await db
    .update(bookings)
    .set({ clientConfirmedAt: now })
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId), isNull(bookings.clientConfirmedAt)));
}

export interface HistoryRow {
  id: string;
  startAt: number;
  status: BookingStatus;
  masterId: string;
  services: { uk: string; en: string }[];
}

/** The client's bookings, newest first, with service names — the history on the admin's booking card. */
export async function clientHistory(db: Db, tenantId: string, clientId: string, limit = 11): Promise<HistoryRow[]> {
  const rows = await db
    .select({ id: bookings.id, startAt: bookings.startAt, status: bookings.status, masterId: bookings.masterId })
    .from(bookings)
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.clientId, clientId)))
    .orderBy(desc(bookings.startAt))
    .limit(limit)
    .all();
  const items = await bookingItemsFor(
    db,
    tenantId,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({ ...r, services: (items.get(r.id) ?? []).map((i) => ({ uk: i.nameUk, en: i.nameEn })) }));
}
