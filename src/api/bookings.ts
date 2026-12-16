// Client booking actions: create (E1, E7, E9), reschedule (OV-04, RU-05, E14), cancel (RU-04), review.
// Double booking is prevented ONLY by the conditional insert/update in the repository batch (06-architecture §9.3);
// the checks here (hours, synthetics, limits) just give the right error code early.
import type { z } from "zod";
import type { createBookingSchema, PaymentMode, rescheduleSchema, reviewSchema, ServicePaymentMode } from "../../shared/types";
import { planBookingJobs } from "../core/jobs";
import { newId } from "../core/ids";
import { prepayAmount, resolvePaymentMode, totals } from "../core/pricing";
import { cancelDeadlineAt, cancellationOutcome, checkCanBook, checkCanReschedule, mustPrepay } from "../core/rules";
import { occupiesTime, orderMastersForAny } from "../core/slots";
import { dayRangeUtc, localDate, MINUTE_MS } from "../core/time";
import {
  activeBookingCount,
  bookingItemsFor,
  cancelBooking,
  createBooking,
  findBookingByIdempotencyKey,
  getBooking,
  rescheduleBooking,
  visitBookings,
  type NewBookingItem,
} from "../db/repos/bookings";
import { ensureClientForTg, findClientByTg, setClientName } from "../db/repos/clients";
import { paidMinorOf } from "../db/repos/payments";
import { addReview } from "../db/repos/reviews";
import type { Booking, Client } from "../db/schema";
import type { Moment } from "../bot/notify";
import { daySlots, loadBusy, nearestSlots, slotRequest, toSlotDto, type Load, type SlotRequest } from "./availability";
import type { ApiCtx } from "./context";
import { fail } from "./errors";

/** Slot hold while the client pays (02-prd §4, 07-payments: invoice validity 900 s). */
export const PAYMENT_HOLD_MS = 15 * MINUTE_MS;
/** Alternatives offered with SLOT_TAKEN (E1). */
const ALTERNATIVES = 3;

async function slotTaken(ctx: ApiCtx, req: SlotRequest, startAt: number, load?: Load): Promise<never> {
  const alternatives = await nearestSlots(ctx, req, localDate(startAt, ctx.tenant.timezone), ALTERNATIVES, startAt, load);
  fail("SLOT_TAKEN", { alternatives: alternatives.map(toSlotDto) });
}

/**
 * Masters to try for `startAt`, best first. OUT_OF_HOURS if the time is not on the working grid at all;
 * an empty list if it is, but busy (incl. demo synthetics, which the SQL guard can't see).
 */
function candidatesAt(ctx: ApiCtx, req: SlotRequest, load: Load, startAt: number): string[] {
  const date = localDate(startAt, ctx.tenant.timezone);
  const open = daySlots(ctx, req, load, date, { ignoreBusy: true }).slots.find((s) => s.startAt === startAt);
  if (!open) fail("OUT_OF_HOURS");
  const { slots, masters } = daySlots(ctx, req, load, date);
  const free = slots.find((s) => s.startAt === startAt);
  return free ? orderMastersForAny(free.masterIds, masters) : [];
}

async function loadDay(ctx: ApiCtx, req: SlotRequest, startAt: number): Promise<Load> {
  const day = dayRangeUtc(localDate(startAt, ctx.tenant.timezone), ctx.tenant.timezone);
  return loadBusy(ctx, req, day.from, day.to);
}

/** What acting on one's own booking needs — the bot has no initData or roles. */
export type OwnCtx = Pick<ApiCtx, "db" | "tenant" | "user" | "now">;

/** The client's own booking, or 404 (also for another client's or another sandbox's id: AC-05). */
export async function ownBooking(ctx: OwnCtx, bookingId: string): Promise<{ booking: Booking; client: Client }> {
  const [booking, client] = await Promise.all([getBooking(ctx.db, ctx.tenant.id, bookingId), findClientByTg(ctx.db, ctx.tenant.id, ctx.user.tgId)]);
  if (!booking || !client || booking.clientId !== client.id) fail("NOT_FOUND");
  return { booking, client };
}

function isActive(b: Booking, now: number): boolean {
  return b.startAt > now && occupiesTime(b.status, b.holdUntil, now);
}

export type CreateInput = z.infer<typeof createBookingSchema>;

/** E7: the same key again → the booking made the first time, before any other check. */
export async function repeated(ctx: ApiCtx, idempotencyKey: string): Promise<{ booking: Booking | null; client: Client | null }> {
  const [booking, client] = await Promise.all([findBookingByIdempotencyKey(ctx.db, ctx.tenant.id, idempotencyKey), findClientByTg(ctx.db, ctx.tenant.id, ctx.user.tgId)]);
  if (booking && booking.clientId !== client?.id) fail("VALIDATION", { fields: ["idempotencyKey"] });
  return { booking, client };
}

/** The sender as a client of this salon, under the name typed on S-CONFIRM. */
export async function bookingClient(ctx: ApiCtx, known: Client | null, name: string): Promise<Client> {
  const { db, tenant, now } = ctx;
  const client = known ?? (await ensureClientForTg(db, tenant.id, { tgId: ctx.user.tgId, name, phone: ctx.user.phone, now }));
  if (client.name === name) return client;
  await setClientName(db, tenant.id, client.id, name);
  return { ...client, name };
}

/**
 * How the visit is paid, or the reason why this client may not book. Over the no-show threshold "pay on site" is
 * refused (RU-03); the client confirms prepayment by sending payOnSite: false, which turns onsite into deposit.
 */
export async function checkLimits(ctx: ApiCtx, client: Client, services: readonly { paymentMode: ServicePaymentMode }[], payOnSite?: boolean): Promise<PaymentMode> {
  const { db, tenant, settings, now } = ctx;
  const forcePrepay = payOnSite === false && mustPrepay(client, settings.prepayThreshold);
  const paymentMode = resolvePaymentMode(services, settings.payment.mode, forcePrepay);
  const activeCount = await activeBookingCount(db, tenant.id, client.id, now);
  const denied = checkCanBook({ client, activeCount, settings, paymentMode, byAdmin: false });
  if (denied) fail(denied);
  return paymentMode;
}

export async function createClientBooking(ctx: ApiCtx, input: CreateInput): Promise<{ booking: Booking; created: boolean }> {
  const { db, tenant, settings, now } = ctx;
  const seen = await repeated(ctx, input.idempotencyKey);
  if (seen.booking) return { booking: seen.booking, created: false };
  const client = await bookingClient(ctx, seen.client, input.name);

  const catalog = await ctx.source.catalog(tenant);
  const req = slotRequest(catalog, input.services, input.master);

  const paymentMode = await checkLimits(ctx, client, req.services, input.payOnSite);

  const load = await loadDay(ctx, req, input.startAt);
  const candidates = candidatesAt(ctx, req, load, input.startAt);
  if (candidates.length === 0) return slotTaken(ctx, req, input.startAt);

  // E9: prices are copied into booking_items now and never follow later catalog changes.
  const items: NewBookingItem[] = req.services.map((s) => ({ serviceId: s.id, nameUk: s.nameUk, nameEn: s.nameEn, priceMinor: s.priceMinor, durationMin: s.durationMin }));
  const { totalMinor } = totals(items);
  const prepayMinor = prepayAmount(totalMinor, paymentMode, settings.payment);
  const holdUntil = prepayMinor > 0 ? now + PAYMENT_HOLD_MS : null;
  const status = prepayMinor > 0 ? "pending_payment" : settings.manualApproval ? "pending_approval" : "confirmed";
  const endAt = input.startAt + req.durationMin * MINUTE_MS;
  const jobs = planBookingJobs({ startAt: input.startAt, endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil });

  // "Any master": if the first one was taken a moment ago, the next one gets it (OV-05).
  for (const masterId of candidates) {
    const res = await createBooking(
      db,
      tenant.id,
      {
        id: newId(),
        locationId: catalog.location.id,
        clientId: client.id,
        masterId,
        startAt: input.startAt,
        endAt,
        status,
        source: "telegram",
        totalMinor,
        prepayMinor,
        paymentMode,
        cancelDeadlineAt: cancelDeadlineAt(input.startAt, settings.cancelDeadlineH),
        holdUntil,
        idempotencyKey: input.idempotencyKey,
      },
      items,
      jobs,
      { now, bufferMin: settings.bufferMin },
    );
    if (res.result === "created") return { booking: res.booking, created: true };
    if (res.result === "duplicate") {
      if (res.booking.clientId !== client.id) fail("VALIDATION", { fields: ["idempotencyKey"] });
      return { booking: res.booking, created: false };
    }
  }
  return slotTaken(ctx, req, input.startAt);
}

export type RescheduleInput = z.infer<typeof rescheduleSchema>;

export async function rescheduleClientBooking(ctx: ApiCtx, bookingId: string, input: RescheduleInput): Promise<{ booking: Booking; before: Moment }> {
  const { db, tenant, settings, now } = ctx;
  const { booking } = await ownBooking(ctx, bookingId);
  if (!isActive(booking, now)) fail("VALIDATION", { fields: ["status"] });
  const denied = checkCanReschedule({ now, cancelDeadlineAt: booking.cancelDeadlineAt, byAdmin: false });
  if (denied) fail(denied);

  const items = (await bookingItemsFor(db, tenant.id, [booking.id])).get(booking.id) ?? [];
  const catalog = await ctx.source.catalog(tenant);
  const durationMin = Math.round((booking.endAt - booking.startAt) / MINUTE_MS);
  const req = slotRequest(
    catalog,
    items.map((i) => i.serviceId),
    input.master ?? booking.masterId,
    { allowHidden: true, durationMin },
  );

  const loaded = await loadDay(ctx, req, input.startAt);
  // The booking's own time does not block its move (OV-04): drop it from the busy list once.
  const selfIdx = loaded.busy.findIndex((b) => b.masterId === booking.masterId && b.startAt === booking.startAt && b.endAt === booking.endAt);
  const load: Load = { ...loaded, busy: loaded.busy.filter((_, i) => i !== selfIdx) };
  const candidates = candidatesAt(ctx, req, load, input.startAt);
  if (candidates.length === 0) return slotTaken(ctx, req, input.startAt);

  const endAt = input.startAt + durationMin * MINUTE_MS;
  // Part of a visit to several masters: the client cannot be with two of them at once.
  const others = (await visitBookings(db, tenant.id, booking)).filter((b) => b.id !== booking.id && occupiesTime(b.status, b.holdUntil, now));
  if (others.some((b) => b.startAt < endAt && b.endAt > input.startAt)) return slotTaken(ctx, req, input.startAt);
  // New reminders for the new time; the payment hold (if any) is not moved.
  const jobs = planBookingJobs({ startAt: input.startAt, endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil: null });
  for (const masterId of candidates) {
    const ok = await rescheduleBooking(
      db,
      tenant.id,
      booking.id,
      booking.version,
      { masterId, startAt: input.startAt, endAt, cancelDeadlineAt: cancelDeadlineAt(input.startAt, settings.cancelDeadlineH) },
      jobs,
      { now, bufferMin: settings.bufferMin },
    );
    const fresh = await getBooking(db, tenant.id, booking.id);
    if (ok && fresh) return { booking: fresh, before: { masterId: booking.masterId, startAt: booking.startAt, endAt: booking.endAt } };
    if (!fresh || fresh.version !== booking.version) fail("VERSION_CONFLICT");
  }
  return slotTaken(ctx, req, input.startAt);
}

export async function cancelClientBooking(
  ctx: OwnCtx,
  bookingId: string,
): Promise<{ booking: Booking; late: boolean; refundMinor: number; changed: boolean }> {
  const { db, tenant, now } = ctx;
  const { booking } = await ownBooking(ctx, bookingId);
  // Repeated tap on "Cancel": the same answer, nothing changes.
  if (booking.status === "cancelled_client") return { booking, late: booking.lateCancel, refundMinor: 0, changed: false };
  if (!isActive(booking, now)) fail("VALIDATION", { fields: ["status"] });

  const outcome = cancellationOutcome({
    by: "client",
    now,
    cancelDeadlineAt: booking.cancelDeadlineAt,
    paidMinor: await paidMinorOf(db, tenant.id, booking),
    unpaid: booking.status === "pending_payment",
  });
  const ok = await cancelBooking(db, tenant.id, booking, outcome, now);
  const fresh = await getBooking(db, tenant.id, booking.id);
  if (!fresh) fail("NOT_FOUND");
  if (!ok) {
    if (fresh.status === "cancelled_client") return { booking: fresh, late: fresh.lateCancel, refundMinor: 0, changed: false };
    fail("VERSION_CONFLICT");
  }
  return { booking: fresh, late: outcome.lateCancel, refundMinor: outcome.refundMinor, changed: true };
}

export type ReviewInput = z.infer<typeof reviewSchema>;

export async function reviewClientBooking(ctx: ApiCtx, bookingId: string, input: ReviewInput): Promise<{ created: boolean; booking: Booking }> {
  const { booking, client } = await ownBooking(ctx, bookingId);
  if (booking.status !== "completed") fail("VALIDATION", { fields: ["status"] });
  const created = await addReview(
    ctx.db,
    ctx.tenant.id,
    { bookingId: booking.id, masterId: booking.masterId, clientId: client.id, rating: input.rating, comment: input.comment ? input.comment : null },
    ctx.now,
  );
  return { created, booking };
}
