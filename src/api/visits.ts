// A visit to several masters (decision 113): ready-made timetables, booking all parts at once, moving and cancelling
// the whole visit. As everywhere, only the conditional insert / update of the repository prevents double booking;
// the checks here see what SQL cannot (working hours, demo visits) and give the right error code.
import type { z } from "zod";
import type { createVisitSchema, PlanDto, rescheduleVisitSchema } from "../../shared/types";
import type { Moment } from "../bot/notify";
import { newId } from "../core/ids";
import { planBookingJobs } from "../core/jobs";
import { planVisits, type PlanDay, type PlanUnit } from "../core/plan";
import { prepayAmount, resolvePaymentMode, splitPrepay, totals } from "../core/pricing";
import { cancelDeadlineAt, cancellationOutcome, checkCanReschedule, isActiveBooking } from "../core/rules";
import { freeDay, orderMastersForAny, type FreeDay, type SlotMaster, type Span } from "../core/slots";
import { addDays, dayRangeUtc, diffDays, localDate, MINUTE_MS, weekday } from "../core/time";
import type { Catalog, CatalogMaster, CatalogService } from "../data/types";
import { bookingItemsFor, cancelVisit, createVisit, rescheduleVisit, visitBookings, type MoveTo, type NewBookingPart } from "../db/repos/bookings";
import { paidMinorOf } from "../db/repos/payments";
import type { Booking, Client } from "../db/schema";
import { bookableDays, loadBusy, slotMasters, slotRequest, type Load } from "./availability";
import { bookingClient, checkLimits, ownBooking, PAYMENT_HOLD_MS, repeated, type OwnCtx } from "./bookings";
import type { ApiCtx } from "./context";
import { fail } from "./errors";

/** Masters by day, as core/plan and the checks need them. The visit being moved does not stand in its own way. */
function dayOf(ctx: ApiCtx, catalog: Catalog, masters: readonly CatalogMaster[], load: Load, date: string): { day: FreeDay; masters: SlotMaster[] } {
  const s = ctx.settings;
  const list = slotMasters(ctx, catalog, masters, load, date);
  const day = freeDay({
    date,
    tz: ctx.tenant.timezone,
    now: ctx.now,
    rules: { stepMin: s.slotStepMin, bufferMin: s.bufferMin, minLeadMin: s.minLeadMin, horizonDays: s.horizonDays },
    masters: list,
  });
  return { day, masters: list };
}

function withoutOwn(load: Load, own: readonly Booking[]): Load {
  if (own.length === 0) return load;
  const busy = [...load.busy];
  for (const o of own) {
    const i = busy.findIndex((b) => b.masterId === o.masterId && b.startAt === o.startAt && b.endAt === o.endAt);
    if (i >= 0) busy.splice(i, 1);
  }
  return { ...load, busy };
}

const uniq = <T>(list: readonly T[]): T[] => [...new Set(list)];

// ---------- timetables ----------

/** `visit`: the client's visit to move — its services stay together as booked. */
export async function visitPlans(ctx: ApiCtx, q: { services?: readonly string[]; visit?: string }): Promise<PlanDto[]> {
  const catalog = await ctx.source.catalog(ctx.tenant);
  let own: Booking[] = [];
  let units: PlanUnit[];
  let servicesOf: (key: string) => string[];
  if (q.visit) {
    own = await movable(ctx, (await ownBooking(ctx, q.visit)).booking);
    const items = await bookingItemsFor(
      ctx.db,
      ctx.tenant.id,
      own.map((b) => b.id),
    );
    servicesOf = (id) => (items.get(id) ?? []).map((i) => i.serviceId);
    units = own.map((b) => {
      const durationMin = Math.round((b.endAt - b.startAt) / MINUTE_MS);
      const able = catalog.masters.filter((m) => (m.visible || m.id === b.masterId) && servicesOf(b.id).every((id) => m.serviceIds.includes(id)));
      // Their own master first: the client chose them.
      return { key: b.id, durationMin, masterIds: uniq([b.masterId, ...able.map((m) => m.id)]) };
    });
  } else {
    servicesOf = (id) => [id];
    units = (q.services ?? []).map((id) => {
      const req = slotRequest(catalog, [id], "any");
      return { key: id, durationMin: req.durationMin, masterIds: req.masters.map((m) => m.id) };
    });
  }
  const ids = new Set(units.flatMap((u) => u.masterIds));
  const masters = catalog.masters.filter((m) => ids.has(m.id));
  const { today, last } = bookableDays(ctx);
  const tz = ctx.tenant.timezone;
  const load = withoutOwn(await loadBusy(ctx, { masters }, dayRangeUtc(today, tz).from, dayRangeUtc(last, tz).to), own);
  const days: PlanDay[] = [];
  for (let date = today, offset = 0; diffDays(date, last) >= 0; date = addDays(date, 1), offset++) {
    days.push({ date, offset, weekend: weekday(date) >= 5, day: dayOf(ctx, catalog, masters, load, date).day });
  }
  const { slotStepMin, bufferMin } = ctx.settings;
  return planVisits(units, days, { merge: own.length === 0, bufferMin, stepMin: slotStepMin }).map((p) => ({
    kind: p.kind,
    waitMin: p.waitMin,
    parts: p.parts.map((x) => ({
      bookingId: own.length > 0 ? (x.keys[0] ?? null) : null,
      services: x.keys.flatMap(servicesOf),
      masterId: x.masterId,
      startAt: x.startAt,
      endAt: x.endAt,
    })),
  }));
}

// ---------- which master takes each part ----------

interface Wanted {
  services: CatalogService[];
  durationMin: number;
  masters: CatalogMaster[];
  startAt: number;
}
interface Placed {
  masterId: string;
  startAt: number;
  endAt: number;
}

const within = (spans: readonly Span[] | undefined, from: number, to: number) => (spans ?? []).some(([s, e]) => from >= s && to <= e);

/**
 * Checks every part as a single booking is checked (hours, grid, free time) and the parts against one another: the
 * client cannot be in two places, a master needs the break between two separate parts. OUT_OF_HOURS, VALIDATION, or
 * null = some time is taken.
 */
async function place(ctx: ApiCtx, catalog: Catalog, wanted: readonly Wanted[], own: readonly Booking[] = []): Promise<Placed[] | null> {
  const tz = ctx.tenant.timezone;
  const { slotStepMin, bufferMin } = ctx.settings;
  const ends = wanted.map((w) => w.startAt + w.durationMin * MINUTE_MS);
  wanted.forEach((a, i) => {
    wanted.forEach((b, j) => {
      if (i !== j && a.startAt < (ends[j] as number) && (ends[i] as number) > b.startAt) fail("VALIDATION", { fields: ["parts"] });
    });
  });
  const masters = catalog.masters.filter((m) => wanted.some((w) => w.masters.includes(m)));
  const dates = wanted.map((w) => localDate(w.startAt, tz)).sort();
  const load = withoutOwn(await loadBusy(ctx, { masters }, dayRangeUtc(dates[0] as string, tz).from, dayRangeUtc(dates[dates.length - 1] as string, tz).to), own);
  const days = new Map(uniq(dates).map((d) => [d, dayOf(ctx, catalog, masters, load, d)]));

  const out: Placed[] = [];
  let taken = false;
  wanted.forEach((w, i) => {
    const endAt = ends[i] as number;
    const at = days.get(localDate(w.startAt, tz)) as { day: FreeDay; masters: SlotMaster[] };
    // Off the grid only where the same visit goes on from one service straight to the next.
    const onGrid = at.day.localMinute(w.startAt) % slotStepMin === 0 || ends.includes(w.startAt);
    const ids = w.masters.map((m) => m.id);
    if (!onGrid || !ids.some((id) => within(at.day.work.get(id), w.startAt, endAt))) fail("OUT_OF_HOURS");
    const clash = (id: string) =>
      out.some((p) => p.masterId === id && p.endAt !== w.startAt && p.startAt !== endAt && p.startAt < endAt + bufferMin * MINUTE_MS && p.endAt + bufferMin * MINUTE_MS > w.startAt);
    const free = ids.filter((id) => within(at.day.free.get(id), w.startAt, endAt) && !clash(id));
    const masterId = orderMastersForAny(free, at.masters)[0];
    if (masterId) out.push({ masterId, startAt: w.startAt, endAt });
    else taken = true;
  });
  return taken ? null : out;
}

/** One rule for a whole day: free cancellation until N hours before the first master of that day. */
function deadlines(ctx: ApiCtx, placed: readonly Placed[]): number[] {
  const day = (p: Placed) => localDate(p.startAt, ctx.tenant.timezone);
  return placed.map((p) => cancelDeadlineAt(Math.min(...placed.filter((x) => day(x) === day(p)).map((x) => x.startAt)), ctx.settings.cancelDeadlineH));
}

// ---------- booking ----------

/** A moment between the check and the insert can be lost to someone else: one more try with fresh data. */
const TRIES = 2;

export type CreateVisitInput = z.infer<typeof createVisitSchema>;

export async function createClientVisit(ctx: ApiCtx, input: CreateVisitInput): Promise<{ bookings: Booking[]; created: boolean }> {
  const { db, tenant, settings, now } = ctx;
  const seen = await repeated(ctx, input.idempotencyKey);
  if (seen.booking) return { bookings: await visitBookings(db, tenant.id, seen.booking), created: false };
  const client: Client = await bookingClient(ctx, seen.client, input.name);

  const catalog = await ctx.source.catalog(tenant);
  const wanted = input.parts
    .map((p): Wanted => ({ ...slotRequest(catalog, p.services, p.master), startAt: p.startAt }))
    .sort((a, b) => a.startAt - b.startAt);
  const all = wanted.flatMap((w) => w.services);
  // The rules see one visit: the strictest service sets how it is paid, the prepayment is taken once.
  const paymentMode = await checkLimits(ctx, client, all, input.payOnSite);
  const sums = wanted.map((w) => totals(w.services).totalMinor);
  const prepayMinor = prepayAmount(sums.reduce((a, b) => a + b, 0), paymentMode, settings.payment);
  const shares = splitPrepay(prepayMinor, sums);
  const holdUntil = prepayMinor > 0 ? now + PAYMENT_HOLD_MS : null;
  const status = prepayMinor > 0 ? "pending_payment" : settings.manualApproval ? "pending_approval" : "confirmed";

  for (let i = 0; i < TRIES; i++) {
    const placed = await place(ctx, catalog, wanted);
    if (!placed) break;
    const until = deadlines(ctx, placed);
    const parts = wanted.map((w, n): NewBookingPart => {
      const { masterId, startAt, endAt } = placed[n] as Placed;
      return {
        booking: {
          id: newId(),
          locationId: catalog.location.id,
          clientId: client.id,
          masterId,
          startAt,
          endAt,
          status,
          source: "telegram",
          totalMinor: sums[n] ?? 0,
          prepayMinor: shares[n] ?? 0,
          paymentMode,
          cancelDeadlineAt: until[n] as number,
          holdUntil,
          idempotencyKey: n === 0 ? input.idempotencyKey : `${input.idempotencyKey}:${n + 1}`,
        },
        items: w.services.map((s) => ({ serviceId: s.id, nameUk: s.nameUk, nameEn: s.nameEn, priceMinor: s.priceMinor, durationMin: s.durationMin })),
        // The hold ends for the whole visit at once: one job, on the first booking.
        jobs: planBookingJobs({ startAt, endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil: n === 0 ? holdUntil : null }),
      };
    });
    const res = await createVisit(db, tenant.id, parts, { now, bufferMin: settings.bufferMin });
    if (res.result === "slot_taken") continue;
    if (res.bookings.some((b) => b.clientId !== client.id)) fail("VALIDATION", { fields: ["idempotencyKey"] });
    return { bookings: res.bookings, created: res.result === "created" };
  }
  return fail("SLOT_TAKEN", { alternatives: [] });
}

// ---------- the whole visit: move, cancel ----------

/** Bookings of the visit that are still ahead. */
async function activeParts(ctx: OwnCtx, booking: Booking): Promise<Booking[]> {
  return (await visitBookings(ctx.db, ctx.tenant.id, booking)).filter((b) => isActiveBooking(b, ctx.now));
}

async function movable(ctx: OwnCtx, booking: Booking): Promise<Booking[]> {
  const rows = await activeParts(ctx, booking);
  if (rows.length === 0 || rows.some((b) => b.status === "pending_payment")) fail("VALIDATION", { fields: ["status"] });
  for (const b of rows) {
    const denied = checkCanReschedule({ now: ctx.now, cancelDeadlineAt: b.cancelDeadlineAt, byAdmin: false });
    if (denied) fail(denied);
  }
  return rows;
}

export interface Move {
  booking: Booking;
  before: Moment;
}

export async function rescheduleClientVisit(ctx: ApiCtx, bookingId: string, input: z.infer<typeof rescheduleVisitSchema>): Promise<Move[]> {
  const { db, tenant, settings, now } = ctx;
  const rows = await movable(ctx, (await ownBooking(ctx, bookingId)).booking);
  // All of the visit or nothing: a part left out would stay behind at its old time.
  if (input.parts.length !== rows.length || rows.some((b) => !input.parts.some((p) => p.bookingId === b.id))) fail("VALIDATION", { fields: ["parts"] });
  const catalog = await ctx.source.catalog(tenant);
  const items = await bookingItemsFor(
    db,
    tenant.id,
    rows.map((b) => b.id),
  );
  const wanted = rows.map((b): Wanted => {
    const p = input.parts.find((x) => x.bookingId === b.id) as (typeof input.parts)[number];
    const durationMin = Math.round((b.endAt - b.startAt) / MINUTE_MS);
    const services = (items.get(b.id) ?? []).map((i) => i.serviceId);
    return { ...slotRequest(catalog, services, p.master ?? b.masterId, { allowHidden: true, durationMin }), startAt: p.startAt };
  });
  for (let i = 0; i < TRIES; i++) {
    const placed = await place(ctx, catalog, wanted, rows);
    if (!placed) break;
    const until = deadlines(ctx, placed);
    const moves = rows.map((booking, n) => {
      const to: MoveTo = { ...(placed[n] as Placed), cancelDeadlineAt: until[n] as number };
      return { booking, to, jobs: planBookingJobs({ startAt: to.startAt, endAt: to.endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil: null }) };
    });
    const ok = await rescheduleVisit(db, tenant.id, moves, { now, bufferMin: settings.bufferMin });
    const fresh = await visitBookings(db, tenant.id, rows[0] as Booking);
    if (ok) {
      return rows
        .map((b) => ({ booking: fresh.find((x) => x.id === b.id) ?? b, before: { masterId: b.masterId, startAt: b.startAt, endAt: b.endAt } }))
        .sort((a, b) => a.booking.startAt - b.booking.startAt);
    }
    if (rows.some((b) => fresh.find((x) => x.id === b.id)?.version !== b.version)) fail("VERSION_CONFLICT");
  }
  return fail("SLOT_TAKEN", { alternatives: [] });
}

/** What cancelling all that is left of the visit means for the money. */
export async function visitCancelOutcome(ctx: OwnCtx, booking: Booking) {
  const rows = await activeParts(ctx, booking);
  const parts = await Promise.all(
    rows.map(async (b) => {
      const paidMinor = await paidMinorOf(ctx.db, ctx.tenant.id, b);
      return { b, paidMinor, ...cancellationOutcome({ by: "client", now: ctx.now, cancelDeadlineAt: b.cancelDeadlineAt, paidMinor, unpaid: b.status === "pending_payment" }) };
    }),
  );
  return {
    rows: parts.map((p) => ({ ...p.b, lateCancel: p.lateCancel })),
    late: parts.some((p) => p.lateCancel),
    paidMinor: parts.reduce((n, p) => n + p.paidMinor, 0),
    refundMinor: parts.reduce((n, p) => n + p.refundMinor, 0),
  };
}

export async function cancelClientVisit(ctx: OwnCtx, bookingId: string): Promise<{ bookings: Booking[]; late: boolean; refundMinor: number; changed: boolean }> {
  const { db, tenant, now } = ctx;
  const { booking } = await ownBooking(ctx, bookingId);
  const o = await visitCancelOutcome(ctx, booking);
  if (o.rows.length === 0) {
    // Repeated tap on "Cancel": the same answer, nothing changes.
    if (booking.status === "cancelled_client") return { bookings: [booking], late: booking.lateCancel, refundMinor: 0, changed: false };
    fail("VALIDATION", { fields: ["status"] });
  }
  const ok = await cancelVisit(db, tenant.id, o.rows, { status: "cancelled_client", lateCancelDelta: o.late ? 1 : 0, refundMinor: o.refundMinor }, now);
  const fresh = (await visitBookings(db, tenant.id, booking)).filter((b) => o.rows.some((r) => r.id === b.id));
  if (!ok) {
    if (!fresh.every((b) => b.status === "cancelled_client")) fail("VERSION_CONFLICT");
    return { bookings: fresh, late: o.late, refundMinor: 0, changed: false };
  }
  return { bookings: fresh, late: o.late, refundMinor: o.refundMinor, changed: true };
}
