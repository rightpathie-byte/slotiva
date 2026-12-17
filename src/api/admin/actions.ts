// Admin (and master) actions on bookings — A-02, A-03, M-02, E3, E21. No Hono here: the bot's Approve / Decline
// buttons (F-A9) call the same functions. Every change is conditional on the version the screen showed (OV-08):
// someone else changed the booking meanwhile → VERSION_CONFLICT, nothing written.
import type { z } from "zod";
import { TIME_HOLDING_STATUSES, type adminCreateBookingSchema, type adminCreateVisitSchema, type BookingStatus } from "../../../shared/types";
import { normalizePhone } from "../../core/phone";
import type { Moment } from "../../bot/notify";
import { newId } from "../../core/ids";
import { planBookingJobs } from "../../core/jobs";
import { totals } from "../../core/pricing";
import { attendanceChange, cancelDeadlineAt, cancellationOutcome, salonCanChange, type AttendanceMark } from "../../core/rules";
import { adminTimeIssue, type BusyRef } from "../../core/slots";
import { dayRangeUtc, localDate, MINUTE_MS, weekday } from "../../core/time";
import type { Catalog, ScheduleBooking, TimeWindow } from "../../data/types";
import {
  approveVisit,
  bookingItemsFor,
  cancelBooking,
  cancelVisit,
  createVisit,
  findBookingByIdempotencyKey,
  getBooking,
  markAttendance,
  rescheduleBooking,
  visitBookings,
} from "../../db/repos/bookings";
import { timeOffFor, type TimeOffRow } from "../../db/repos/catalog";
import { createPhoneClient, findClientsByPhone, getClient } from "../../db/repos/clients";
import { setDemoOverride } from "../../db/repos/demo";
import { paidMinorOf } from "../../db/repos/payments";
import type { Booking, Client } from "../../db/schema";
import { slotRequest } from "../availability";
import type { ApiCtx } from "../context";
import { fail } from "../errors";
import { visitDeadlines } from "../visits";

export type ActionCtx = Pick<ApiCtx, "db" | "tenant" | "settings" | "source" | "now">;

/** A demo synthetic booking id: "syn_<YYYY-MM-DD>_<n>". */
const SYN_RE = /^syn_(\d{4}-\d{2}-\d{2})_/;

/** A synthetic booking of the demo schedule, or null. */
export async function syntheticBooking(ctx: ActionCtx, id: string): Promise<ScheduleBooking | null> {
  const m = SYN_RE.exec(id);
  if (!m || ctx.tenant.mode !== "demo") return null;
  const day = dayRangeUtc(m[1] as string, ctx.tenant.timezone);
  const rows = await ctx.source.bookingsForSchedule(ctx.tenant, day);
  return rows.find((r) => r.id === id) ?? null;
}

async function stored(ctx: ActionCtx, id: string, masterId?: string): Promise<Booking> {
  const b = await getBooking(ctx.db, ctx.tenant.id, id);
  if (!b || (masterId && b.masterId !== masterId)) fail("NOT_FOUND"); // AC-04: another master's booking is "not found"
  return b;
}

function checkVersion(b: { version: number }, version: number): void {
  if (b.version !== version) fail("VERSION_CONFLICT");
}

// ── «Прийшов» / «Не прийшов» ────────────────────────────────────────────────

export async function markVisit(
  ctx: ActionCtx,
  id: string,
  mark: AttendanceMark,
  version: number,
  onlyMaster?: string,
): Promise<{ status: BookingStatus; noShows: number | null }> {
  const syn = await syntheticBooking(ctx, id);
  if (syn) {
    if (onlyMaster && syn.masterId !== onlyMaster) fail("NOT_FOUND");
    const change = attendanceChange(mark, syn, ctx.now);
    if (!change) fail("VALIDATION", { fields: ["status"] });
    await setDemoOverride(ctx.db, ctx.tenant.id, id, change.status, ctx.now);
    return { status: change.status, noShows: null };
  }
  const b = await stored(ctx, id, onlyMaster);
  checkVersion(b, version);
  const change = attendanceChange(mark, b, ctx.now);
  if (!change) fail("VALIDATION", { fields: ["status"] });
  const ok = await markAttendance(ctx.db, ctx.tenant.id, b, change.status, change.noShowDelta, ctx.now);
  if (!ok) fail("VERSION_CONFLICT");
  const client = await getClient(ctx.db, ctx.tenant.id, b.clientId);
  return { status: change.status, noShows: client?.noShowCount ?? null };
}

// ── Скасувати / Відхилити ───────────────────────────────────────────────────

/** The salon cancels (D-ADM-CANCEL) or declines a pending one (`declined`). Refund regardless of deadline (RU-06). */
export async function salonCancel(
  ctx: ActionCtx,
  id: string,
  version: number,
  opts: { declined?: boolean; master?: string; visit?: boolean } = {},
): Promise<{ booking: Booking | null; refundMinor: number; whole: boolean }> {
  const syn = await syntheticBooking(ctx, id);
  if (syn) {
    if (opts.master && syn.masterId !== opts.master) fail("NOT_FOUND");
    if (opts.declined || !salonCanChange({ ...syn, holdUntil: null }, ctx.now)) fail("VALIDATION", { fields: ["status"] });
    await setDemoOverride(ctx.db, ctx.tenant.id, id, "cancelled_salon", ctx.now);
    return { booking: null, refundMinor: 0, whole: false };
  }
  const b = await stored(ctx, id, opts.master);
  checkVersion(b, version);
  if (opts.declined ? b.status !== "pending_approval" : !salonCanChange(b, ctx.now)) fail("VALIDATION", { fields: ["status"] });
  // An unpaid or not yet approved visit to several masters is one thing: one invoice, one answer for all of it.
  const whole = b.groupId !== null && (opts.visit || opts.declined || b.status !== "confirmed");
  if (whole) {
    const rows = (await visitBookings(ctx.db, ctx.tenant.id, b)).filter((x) => (opts.declined ? x.status === "pending_approval" : salonCanChange(x, ctx.now)));
    let refundMinor = 0;
    for (const x of rows) refundMinor += await paidMinorOf(ctx.db, ctx.tenant.id, x);
    const change = { status: "cancelled_salon" as const, lateCancelDelta: 0 as const, refundMinor };
    if (!(await cancelVisit(ctx.db, ctx.tenant.id, rows.map((x) => ({ ...x, lateCancel: false })), change, ctx.now))) fail("VERSION_CONFLICT");
    return { booking: await stored(ctx, id), refundMinor, whole };
  }
  const paidMinor = await paidMinorOf(ctx.db, ctx.tenant.id, b);
  const outcome = cancellationOutcome({ by: "salon", now: ctx.now, cancelDeadlineAt: b.cancelDeadlineAt, paidMinor });
  const ok = await cancelBooking(ctx.db, ctx.tenant.id, b, outcome, ctx.now);
  if (!ok) fail("VERSION_CONFLICT");
  return { booking: await stored(ctx, id), refundMinor: outcome.refundMinor, whole: false };
}

// ── Підтвердити ─────────────────────────────────────────────────────────────

/** All bookings of the visit at once: half a visit is of no use to the client. */
export async function approve(ctx: ActionCtx, id: string, version: number): Promise<Booking> {
  const b = await stored(ctx, id);
  checkVersion(b, version);
  if (b.status !== "pending_approval") fail("VALIDATION", { fields: ["status"] });
  const ok = await approveVisit(ctx.db, ctx.tenant.id, b, ctx.now);
  if (!ok) fail("VERSION_CONFLICT");
  return stored(ctx, id);
}

// ── Час для запису адміном ──────────────────────────────────────────────────

/** What timeIssue needs, loaded once for several masters and days. */
export interface AdminTimeLoad {
  catalog: Catalog;
  schedule: ScheduleBooking[];
  timeOff: TimeOffRow[];
}

export async function loadAdminTime(ctx: ActionCtx, masterIds: readonly string[], range: TimeWindow, catalog?: Catalog): Promise<AdminTimeLoad> {
  const pad = ctx.settings.bufferMin * MINUTE_MS + 12 * 60 * MINUTE_MS;
  const window = { from: range.from - pad, to: range.to + pad };
  const [cat, schedule, timeOff] = await Promise.all([
    catalog ?? ctx.source.catalog(ctx.tenant),
    ctx.source.bookingsForSchedule(ctx.tenant, window, masterIds.length === 1 ? masterIds[0] : undefined),
    timeOffFor(ctx.db, ctx.tenant.id, masterIds, window),
  ]);
  return { catalog: cat, schedule, timeOff };
}

/** null = [startAt, endAt) is the master's working time and free, with the buffer from other bookings. */
export function timeIssue(
  ctx: ActionCtx,
  load: AdminTimeLoad,
  masterId: string,
  startAt: number,
  endAt: number,
  ignoreId?: string,
): { code: "OUT_OF_HOURS" } | { code: "OVERLAP"; other: ScheduleBooking | undefined } | null {
  const tz = ctx.tenant.timezone;
  const date = localDate(startAt, tz);
  const wd = weekday(date);
  // Every time-holding status counts as busy here (a pending payment too): the conditional insert decides finally.
  const mine = load.schedule.filter((b) => b.masterId === masterId && b.id !== ignoreId && (TIME_HOLDING_STATUSES as readonly string[]).includes(b.status));
  const issue = adminTimeIssue({
    date,
    tz,
    startAt,
    endAt,
    hours: load.catalog.hours.filter((h) => h.masterId === masterId && h.weekday === wd),
    breaks: load.catalog.breaks.filter((b) => b.masterId === masterId && b.weekday === wd),
    timeOff: load.timeOff.filter((o) => o.masterId === masterId),
    busy: mine.map((b): BusyRef => ({ ref: b.id, startAt: b.startAt, endAt: b.endAt })),
    bufferMin: ctx.settings.bufferMin,
  });
  return issue?.code === "OVERLAP" ? { code: "OVERLAP", other: mine.find((b) => b.id === issue.ref) } : issue;
}

/**
 * Is [startAt, startAt + duration) free for the master (A-03): working time and the buffer from other bookings,
 * stored and synthetic. Throws OUT_OF_HOURS, or OVERLAP with the other booking's client and time (S-ADM-NEW).
 */
async function checkAdminTime(ctx: ActionCtx, masterId: string, startAt: number, endAt: number, { ignoreId, catalog }: { ignoreId?: string; catalog?: Catalog } = {}): Promise<void> {
  const load = await loadAdminTime(ctx, [masterId], { from: startAt, to: endAt }, catalog);
  const issue = timeIssue(ctx, load, masterId, startAt, endAt, ignoreId);
  if (issue?.code === "OUT_OF_HOURS") fail("OUT_OF_HOURS");
  if (issue?.code === "OVERLAP") fail("OVERLAP", { client: issue.other?.clientName ?? "", startAt: issue.other?.startAt ?? 0, endAt: issue.other?.endAt ?? 0 });
}

/** The admin may not place a visit long in the past (a walk-in that started a moment ago is fine). */
const PAST_GRACE_MS = 30 * MINUTE_MS;

// ── Перенести ───────────────────────────────────────────────────────────────

export async function salonReschedule(
  ctx: ActionCtx,
  id: string,
  input: { version: number; startAt: number; master?: string },
): Promise<{ booking: Booking; before: Moment }> {
  const b = await stored(ctx, id);
  checkVersion(b, input.version);
  if (!salonCanChange(b, ctx.now)) fail("VALIDATION", { fields: ["status"] });
  if (input.startAt < ctx.now - PAST_GRACE_MS) fail("VALIDATION", { fields: ["startAt"] });
  const masterId = input.master ?? b.masterId;
  const durationMin = Math.round((b.endAt - b.startAt) / MINUTE_MS);
  if (masterId !== b.masterId) {
    // The new master must do every service of the visit (E10: hidden services still count).
    const catalog = await ctx.source.catalog(ctx.tenant);
    const list = (await bookingItemsFor(ctx.db, ctx.tenant.id, [b.id])).get(b.id) ?? [];
    slotRequest(
      catalog,
      list.map((i) => i.serviceId),
      masterId,
      { allowHidden: true, durationMin },
    );
  }
  const endAt = input.startAt + durationMin * MINUTE_MS;
  await checkAdminTime(ctx, masterId, input.startAt, endAt, { ignoreId: b.id });
  const jobs = planBookingJobs({ startAt: input.startAt, endAt, now: ctx.now, reviewDelayH: ctx.settings.reviewDelayH, holdUntil: null });
  const ok = await rescheduleBooking(
    ctx.db,
    ctx.tenant.id,
    b.id,
    b.version,
    { masterId, startAt: input.startAt, endAt, cancelDeadlineAt: cancelDeadlineAt(input.startAt, ctx.settings.cancelDeadlineH) },
    jobs,
    { now: ctx.now, bufferMin: ctx.settings.bufferMin },
  );
  const fresh = await stored(ctx, id);
  if (!ok) {
    if (fresh.version !== b.version) fail("VERSION_CONFLICT");
    fail("OVERLAP", { client: "", startAt: 0, endAt: 0 }); // taken a moment ago, after the check above
  }
  return { booking: fresh, before: { masterId: b.masterId, startAt: b.startAt, endAt: b.endAt } };
}

// ── Передати іншому майстру (F-A8) ─────────────────────────────────────────

/**
 * The same visit at the same time goes to another master. The client did not ask for this, so from now on they may
 * cancel or move it up to the start without it counting as late: the free-cancellation deadline becomes the start.
 */
export async function salonTransfer(ctx: ActionCtx, id: string, input: { version: number; from: string; to: string }): Promise<Booking> {
  const b = await stored(ctx, id, input.from);
  checkVersion(b, input.version);
  if (!salonCanChange(b, ctx.now)) fail("VALIDATION", { fields: ["status"] });
  const load = await loadAdminTime(ctx, [input.to], { from: b.startAt, to: b.endAt });
  const master = load.catalog.masters.find((m) => m.id === input.to && m.visible);
  const items = (await bookingItemsFor(ctx.db, ctx.tenant.id, [b.id])).get(b.id) ?? [];
  if (!master || input.to === input.from || !items.every((i) => master.serviceIds.includes(i.serviceId))) fail("VALIDATION", { fields: ["toMaster"] });
  const issue = timeIssue(ctx, load, input.to, b.startAt, b.endAt, b.id);
  if (issue) fail(issue.code);
  const jobs = planBookingJobs({ startAt: b.startAt, endAt: b.endAt, now: ctx.now, reviewDelayH: ctx.settings.reviewDelayH, holdUntil: null });
  const ok = await rescheduleBooking(
    ctx.db,
    ctx.tenant.id,
    b.id,
    b.version,
    { masterId: input.to, startAt: b.startAt, endAt: b.endAt, cancelDeadlineAt: b.startAt },
    jobs,
    { now: ctx.now, bufferMin: ctx.settings.bufferMin },
  );
  const fresh = await stored(ctx, id);
  if (!ok) fail(fresh.version !== b.version ? "VERSION_CONFLICT" : "OVERLAP");
  return fresh;
}

// ── Ручний запис ────────────────────────────────────────────────────────────

export type AdminCreateInput = z.infer<typeof adminCreateBookingSchema>;

async function clientFor(ctx: ActionCtx, input: AdminCreateInput["client"]): Promise<Client> {
  if ("id" in input) {
    const c = await getClient(ctx.db, ctx.tenant.id, input.id);
    if (!c) fail("NOT_FOUND");
    return c;
  }
  const phone = normalizePhone(input.phone);
  if (!phone) fail("VALIDATION", { fields: ["client.phone"] });
  const known = await findClientsByPhone(ctx.db, ctx.tenant.id, phone);
  return known[0] ?? createPhoneClient(ctx.db, ctx.tenant.id, { name: input.name, phone, now: ctx.now });
}

export type AdminVisitInput = z.infer<typeof adminCreateVisitSchema>;

/**
 * A-03: the admin books for a client, with one master or several at once (decision 124). Client limits and blocks do
 * not apply (F-A3), payment on site, confirmed at once. The same conditional insert as for clients guards against
 * double booking: all parts or none.
 */
export async function createAdminVisit(ctx: ActionCtx, input: AdminVisitInput): Promise<{ bookings: Booking[]; created: boolean }> {
  const { db, tenant, settings, now } = ctx;
  // E7: a repeated request finds its own booking first, otherwise it would "overlap" with itself.
  const previous = await findBookingByIdempotencyKey(db, tenant.id, input.idempotencyKey);
  if (previous) return { bookings: await visitBookings(db, tenant.id, previous), created: false };
  const catalog = await ctx.source.catalog(tenant);
  const parts = input.parts
    .map((p) => {
      const req = slotRequest(catalog, p.services, p.master, { allowHidden: true });
      return { services: req.services, master: p.master, startAt: p.startAt, endAt: p.startAt + req.durationMin * MINUTE_MS };
    })
    .sort((a, b) => a.startAt - b.startAt);
  if (parts.some((p) => p.startAt < now - PAST_GRACE_MS)) fail("VALIDATION", { fields: ["startAt"] });
  // The client cannot be with two masters at once.
  if (parts.some((p, i) => p.startAt < (parts[i - 1]?.endAt ?? 0))) fail("VALIDATION", { fields: ["parts"] });
  for (const p of parts) await checkAdminTime(ctx, p.master, p.startAt, p.endAt, { catalog });
  const client = await clientFor(ctx, input.client); // after the time check: a refused booking leaves no new client

  const until = visitDeadlines(ctx, parts);
  const res = await createVisit(
    db,
    tenant.id,
    parts.map((p, n) => ({
      booking: {
        id: newId(),
        locationId: catalog.location.id,
        clientId: client.id,
        masterId: p.master,
        startAt: p.startAt,
        endAt: p.endAt,
        status: "confirmed",
        source: client.tgId !== null ? "telegram" : "phone",
        totalMinor: totals(p.services).totalMinor,
        prepayMinor: 0,
        paymentMode: "onsite",
        cancelDeadlineAt: until[n] as number,
        holdUntil: null,
        idempotencyKey: n === 0 ? input.idempotencyKey : `${input.idempotencyKey}:${n + 1}`,
      },
      items: p.services.map((s) => ({ serviceId: s.id, nameUk: s.nameUk, nameEn: s.nameEn, priceMinor: s.priceMinor, durationMin: s.durationMin })),
      jobs: planBookingJobs({ startAt: p.startAt, endAt: p.endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil: null }),
    })),
    { now, bufferMin: settings.bufferMin },
  );
  if (res.result === "slot_taken") fail("OVERLAP", { client: "", startAt: 0, endAt: 0 });
  return { bookings: res.bookings, created: res.result === "created" };
}

export async function createAdminBooking(ctx: ActionCtx, { services, master, startAt, ...input }: AdminCreateInput): Promise<{ booking: Booking; created: boolean }> {
  const { bookings, created } = await createAdminVisit(ctx, { ...input, parts: [{ services, master, startAt }] });
  return { booking: bookings[0] as Booking, created };
}
