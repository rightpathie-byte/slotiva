// Bookings: the conditional insert against double booking (06-architecture §9.3), reads for slots, schedule and stats.
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql, type SQL } from "drizzle-orm";
import { TIME_HOLDING_STATUSES, type BookingSource, type BookingStatus, type PaymentMode } from "../../../shared/types";
import { BOOKING_TIME_JOBS } from "../../core/jobs";
import { newId } from "../../core/ids";
import { paidShare } from "../../core/pricing";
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

/** A booking of a visit: the visit is all bookings with the same `groupId`, or the booking alone. */
export type VisitRef = Pick<Booking, "id" | "groupId">;

/** SQL: the rows of the visit this booking belongs to. `alias` as in `from bookings <alias>`. */
export const ofVisit = (b: VisitRef, alias = "bookings") => (b.groupId ? sql`${sql.raw(alias)}.group_id = ${b.groupId}` : sql`${sql.raw(alias)}.id = ${b.id}`);

/** SQL: no other booking of the visit carries this mark yet. One visit is one offence, however many masters (decision 122). */
const firstMark = (tenantId: string, b: VisitRef, mark: SQL, ids: readonly string[] = [b.id]): SQL =>
  b.groupId
    ? sql`not exists (select 1 from bookings o where o.tenant_id = ${tenantId} and o.group_id = ${b.groupId} and o.id not in (select value from json_each(${JSON.stringify(ids)})) and ${mark})`
    : sql`1 = 1`;

export interface NewBookingPart {
  booking: NewBookingInput;
  items: readonly NewBookingItem[];
  jobs: readonly PlannedJob[];
}

export type CreateVisitResult = { result: "created" | "duplicate"; bookings: Booking[] } | { result: "slot_taken" };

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
  const r = await createVisit(db, tenantId, [{ booking: b, items, jobs }], opts);
  return r.result === "slot_taken" ? r : { result: r.result, booking: r.bookings[0] as Booking };
}

/** `with v as (…)`: a short list of rows bound as ONE JSON parameter. */
const rowsAsV = (rows: readonly Record<string, string | number>[]): SQL => {
  const cols = Object.keys(rows[0] ?? {});
  return sql`with v as (select ${sql.raw(cols.map((c) => `json_extract(value, '$.${c}') as ${c}`).join(", "))} from json_each(${JSON.stringify(rows)}))`;
};

/** SQL: some row of `v` (master_id, start_at, end_at) meets another time-holding booking of its master, buffer included. */
const overlaps = (tenantId: string, opts: { now: number; bufferMin: number }, exceptOurs: SQL = sql``): SQL => {
  const bufferMs = opts.bufferMin * MINUTE_MS;
  // `cross join` keeps the order: for each of the few rows of v, one look into the master's index.
  return sql`exists (select 1 from v cross join bookings o
      where o.tenant_id = ${tenantId} and o.master_id = v.master_id
        and o.status in (${HOLDING}) and (o.status <> 'pending_payment' or o.hold_until > ${opts.now})
        and o.start_at < v.end_at + ${bufferMs} and o.end_at + ${bufferMs} > v.start_at ${exceptOurs})`;
};

/**
 * Bookings of one client made together: all of them or none. One INSERT checks every part, so half a visit can never
 * appear. Two parts or more get the same `group_id`, the id of the first one, which also carries the client's
 * idempotency key.
 */
export async function createVisit(db: Db, tenantId: string, parts: readonly NewBookingPart[], opts: { now: number; bufferMin: number }): Promise<CreateVisitResult> {
  const lead = parts[0]?.booking;
  if (!lead) throw new Error("createVisit: no parts");
  const groupId = parts.length > 1 ? lead.id : null;
  const v = rowsAsV(
    parts.map(({ booking: b }) => ({
      id: b.id,
      master_id: b.masterId,
      start_at: b.startAt,
      end_at: b.endAt,
      total_minor: b.totalMinor,
      prepay_minor: b.prepayMinor,
      cancel_deadline_at: b.cancelDeadlineAt,
      idempotency_key: b.idempotencyKey,
    })),
  );
  const insertBookings = sql`
    insert into bookings (id, tenant_id, location_id, client_id, master_id, start_at, end_at, status, source,
      total_minor, prepay_minor, payment_mode, cancel_deadline_at, hold_until, client_confirmed_at, late_cancel,
      cancel_reason, idempotency_key, version, created_at, updated_at, group_id)
    ${v}
    select v.id, ${tenantId}, ${lead.locationId}, ${lead.clientId}, v.master_id, v.start_at, v.end_at, ${lead.status}, ${lead.source},
      v.total_minor, v.prepay_minor, ${lead.paymentMode}, v.cancel_deadline_at, ${lead.holdUntil}, null, 0,
      null, v.idempotency_key, 1, ${opts.now}, ${opts.now}, ${groupId}
    from v
    where not exists (
      select 1 from bookings where tenant_id = ${tenantId} and idempotency_key = ${lead.idempotencyKey}
    ) and not ${overlaps(tenantId, opts)}`;

  const inserted = sql`exists (select 1 from bookings where id = ${lead.id} and tenant_id = ${tenantId})`;
  const itemCols = ["booking_id", "position", "service_id", "name_uk", "name_en", "price_minor", "duration_min"];
  const itemRows = parts.flatMap(({ booking: b, items }) => items.map((i, position) => [b.id, position, i.serviceId, i.nameUk, i.nameEn, i.priceMinor, i.durationMin]));
  const insertItems = chunk(itemRows, rowsPerInsert(itemCols.length, 2)).map(
    (part) => sql`insert into booking_items (${sql.raw(itemCols.join(", "))}) select * from (values ${valuesList(part)}) where ${inserted}`,
  );
  await rawBatch(db, [insertBookings, ...insertItems, ...parts.flatMap((p) => guardedJobInserts(tenantId, p.booking.id, p.jobs, inserted, 2))]);

  const row = await findBookingByIdempotencyKey(db, tenantId, lead.idempotencyKey);
  if (!row) return { result: "slot_taken" };
  return { result: row.id === lead.id ? "created" : "duplicate", bookings: await visitBookings(db, tenantId, row) };
}

/** Every booking of the visit, in time order (an ordinary booking is returned as it is, without a query). */
export async function visitBookings(db: Db, tenantId: string, b: Booking): Promise<Booking[]> {
  if (!b.groupId) return [b];
  return db
    .select()
    .from(bookings)
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.groupId, b.groupId)))
    .orderBy(asc(bookings.startAt))
    .all();
}

export async function getBooking(db: Db, tenantId: string, bookingId: string): Promise<Booking | null> {
  return (await db.select().from(bookings).where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId))).get()) ?? null;
}

/** The client's future visits that hold time — the active limit (RU-01). A visit to several masters counts once. */
export async function activeBookingCount(db: Db, tenantId: string, clientId: string, now: number): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(distinct coalesce(${bookings.groupId}, ${bookings.id}))` })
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
        prepayMinor: bookings.prepayMinor,
        lateCancel: bookings.lateCancel,
        groupId: bookings.groupId,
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
      .select({ bookingId: bookings.id, minor: sql<number>`sum(${payments.amountMinor} - ${payments.refundedMinor})` })
      .from(bookings)
      .innerJoin(payments, sql`${payments.bookingId} = coalesce(${bookings.groupId}, ${bookings.id})`)
      .where(and(inWindow, eq(payments.status, "success")))
      .groupBy(bookings.id),
  ]);
  const servicesOf = new Map<string, StatsBooking["services"][number][]>();
  for (const i of items) {
    const list = servicesOf.get(i.bookingId) ?? [];
    list.push({ id: i.serviceId, name: { uk: i.nameUk, en: i.nameEn } });
    servicesOf.set(i.bookingId, list);
  }
  const paidOf = new Map(paid.map((p) => [p.bookingId, Number(p.minor)]));
  return {
    bookings: rows.map(({ prepayMinor, lateCancel, groupId, ...r }) => ({
      ...r,
      synthetic: false,
      paidMinor: paidShare({ groupId, status: r.status, lateCancel, prepayMinor }, paidOf.get(r.id) ?? 0),
      services: servicesOf.get(r.id) ?? [],
    })),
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
  booking: Pick<Booking, "id" | "groupId" | "clientId" | "version">,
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
      where tenant_id = ${tenantId} and id = ${booking.clientId} and ${done} and ${firstMark(tenantId, booking, sql`o.late_cancel = 1`)}`);
  }
  if (change.refundMinor > 0) statements.push(requestRefund(tenantId, booking, change.refundMinor, done, now));
  statements.push(sql`update scheduled_jobs set status = 'cancelled'
    where tenant_id = ${tenantId} and ref_id = ${booking.id} and status = 'pending' and ${done}`);
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/**
 * Cancels several bookings of one visit in ONE batch, like cancelBooking: all of them or none. The late-cancel counter
 * grows by one at most: it was one visit. false = one of them has changed meanwhile.
 */
export async function cancelVisit(
  db: Db,
  tenantId: string,
  visit: readonly (Pick<Booking, "id" | "groupId" | "clientId" | "version"> & { lateCancel: boolean })[],
  change: { status: BookingStatus; lateCancelDelta: 0 | 1; refundMinor: number },
  now: number,
): Promise<boolean> {
  const lead = visit[0];
  if (!lead) return false;
  const v = rowsAsV(visit.map((b) => ({ id: b.id, version: b.version, late: b.lateCancel ? 1 : 0 })));
  const ids = JSON.stringify(visit.map((b) => b.id));
  const update = sql`${v} update bookings set status = ${change.status}, late_cancel = (select late from v where v.id = bookings.id),
      version = version + 1, updated_at = ${now}
    where tenant_id = ${tenantId} and id in (select id from v)
      and (select count(*) from v join bookings b on b.id = v.id and b.version = v.version where b.tenant_id = ${tenantId}) = ${visit.length}`;
  const done = sql`exists (select 1 from bookings where tenant_id = ${tenantId} and id = ${lead.id}
    and version = ${lead.version + 1} and status = ${change.status} and updated_at = ${now})`;
  const statements = [update];
  if (change.lateCancelDelta > 0) {
    statements.push(sql`update clients set late_cancel_count = late_cancel_count + 1
      where tenant_id = ${tenantId} and id = ${lead.clientId} and ${done} and ${firstMark(tenantId, lead, sql`o.late_cancel = 1`, visit.map((b) => b.id))}`);
  }
  if (change.refundMinor > 0) statements.push(requestRefund(tenantId, lead, change.refundMinor, done, now));
  statements.push(sql`update scheduled_jobs set status = 'cancelled'
    where tenant_id = ${tenantId} and ref_id in (select value from json_each(${ids})) and status = 'pending' and ${done}`);
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/** Cron, across salons: visits whose time has come while the salon has not answered. One booking of each visit. */
export async function unansweredVisits(db: Db, now: number, limit: number): Promise<Booking[]> {
  return db
    .select()
    .from(bookings)
    .where(and(eq(bookings.status, "pending_approval"), sql`${bookings.startAt} <= ${now}`))
    .groupBy(sql`coalesce(${bookings.groupId}, ${bookings.id})`)
    .orderBy(asc(bookings.startAt))
    .limit(limit)
    .all();
}

/** The salon approves the whole visit at once, from the version the screen showed. false = changed meanwhile. */
export async function approveVisit(db: Db, tenantId: string, b: Pick<Booking, "id" | "groupId" | "version">, now: number): Promise<boolean> {
  const [r] = await rawBatch(db, [
    sql`update bookings set status = 'confirmed', version = version + 1, updated_at = ${now}
      where tenant_id = ${tenantId} and ${ofVisit(b)} and status = 'pending_approval'
        and exists (select 1 from bookings x where x.tenant_id = ${tenantId} and x.id = ${b.id} and x.version = ${b.version} and x.status = 'pending_approval')`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

/**
 * Moves several bookings of one visit in ONE batch: all of them or none (a version changed or a new time is taken → none).
 * Their own old times do not count as taken. Jobs as in rescheduleBooking.
 */
export async function rescheduleVisit(
  db: Db,
  tenantId: string,
  moves: readonly { booking: Pick<Booking, "id" | "version">; to: MoveTo; jobs: readonly PlannedJob[] }[],
  opts: { now: number; bufferMin: number },
): Promise<boolean> {
  const lead = moves[0];
  if (!lead) return false;
  const v = rowsAsV(
    moves.map(({ booking: b, to }) => ({ id: b.id, version: b.version, master_id: to.masterId, start_at: to.startAt, end_at: to.endAt, deadline: to.cancelDeadlineAt })),
  );
  const ids = JSON.stringify(moves.map((m) => m.booking.id));
  const update = sql`${v} update bookings set
      master_id = (select master_id from v where v.id = bookings.id), start_at = (select start_at from v where v.id = bookings.id),
      end_at = (select end_at from v where v.id = bookings.id), cancel_deadline_at = (select deadline from v where v.id = bookings.id),
      client_confirmed_at = null, version = version + 1, updated_at = ${opts.now}
    where tenant_id = ${tenantId} and id in (select id from v)
      and (select count(*) from v join bookings b on b.id = v.id and b.version = v.version where b.tenant_id = ${tenantId}) = ${moves.length}
      and not ${overlaps(tenantId, opts, sql`and o.id not in (select id from v)`)}`;
  const moved = sql`exists (select 1 from bookings where tenant_id = ${tenantId} and id = ${lead.booking.id}
    and version = ${lead.booking.version + 1} and start_at = ${lead.to.startAt} and updated_at = ${opts.now})`;
  const results = await rawBatch(db, [
    update,
    // Planned anew below; a reminder that no longer makes sense stays cancelled.
    sql`update scheduled_jobs set status = 'cancelled'
      where tenant_id = ${tenantId} and ref_id in (select value from json_each(${ids})) and status = 'pending'
        and kind in (select value from json_each(${JSON.stringify(BOOKING_TIME_JOBS)})) and ${moved}`,
    ...moves.flatMap((m) =>
      m.jobs.map(
        (j) => sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
      select ${newId()}, ${tenantId}, ${j.kind}, ${m.booking.id}, ${j.runAt}, 'pending', 0 where ${moved}
      on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0`,
      ),
    ),
  ]);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/**
 * «Прийшов» / «Не прийшов» in ONE batch: the status (only from `booking.version`) and, if it changed, the client's
 * no-show counter: once for the whole visit, taken back with its last no-show. false = version conflict.
 */
export async function markAttendance(
  db: Db,
  tenantId: string,
  booking: Pick<Booking, "id" | "groupId" | "clientId" | "version">,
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
      where tenant_id = ${tenantId} and id = ${booking.clientId} and ${done} and ${firstMark(tenantId, booking, sql`o.status = 'no_show'`)}`);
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
export async function confirmByClient(db: Db, tenantId: string, bookingIds: readonly string[], now: number): Promise<void> {
  await db
    .update(bookings)
    .set({ clientConfirmedAt: now })
    .where(and(eq(bookings.tenantId, tenantId), inIds(bookings.id, bookingIds), isNull(bookings.clientConfirmedAt)));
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
