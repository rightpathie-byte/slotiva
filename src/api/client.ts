// Client endpoints (06-architecture §7.2), mounted under /api after authenticate.
import { Hono, type Context } from "hono";
import type { z } from "zod";
import {
  availabilityQuerySchema,
  createBookingSchema,
  createVisitSchema,
  myBookingsQuerySchema,
  nearestQuerySchema,
  patchMeSchema,
  plansQuerySchema,
  rescheduleSchema,
  rescheduleVisitSchema,
  reviewSchema,
  slotsQuerySchema,
  type AvailabilityDayDto,
  type DaySlotsDto,
} from "../../shared/types";
import { toHex } from "../core/crypto";
import { occupiesTime } from "../core/slots";
import { addDays, dayRangeUtc, diffDays, MINUTE_MS } from "../core/time";
import { bookingItemsFor, clientBookings, visitBookings } from "../db/repos/bookings";
import { normalizePhone } from "../core/phone";
import { ensureClientForTg, findClientByTg, setClientName, setClientPhone } from "../db/repos/clients";
import { dropUnpaidBooking } from "../db/repos/payments";
import { reviewedBookingIds } from "../db/repos/reviews";
import { setUserLang, setUserPhone } from "../db/repos/users";
import type { Booking } from "../db/schema";
import { openInvoice, payOnsite, paymentState } from "../pay/invoice";
import { payDeps, tell } from "../pay/reconcile";
import { bookableDays, daySlots, loadBusy, nearestSlots, partOfDay, slotRequest, toSlotDto, withoutBookings } from "./availability";
import { cancelClientBooking, createClientBooking, ownBooking, rescheduleClientBooking, reviewClientBooking } from "./bookings";
import type { ApiCtx, AppEnv } from "./context";
import { bookingDto, historyDto, icsUrl, meDto, salonDto } from "./dto";
import { inBackground, notifyLater, settlePaymentLater, syncSheetLater } from "./background";
import { fail, validationDetails } from "./errors";
import { rateLimit } from "./rateLimit";
import { cancelClientVisit, createClientVisit, rescheduleClientVisit, visitPlans } from "./visits";

/** Request body limit (08-quality §3.3). */
export const MAX_BODY_BYTES = 32 * 1024;

export async function readJson<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
  const declared = Number(c.req.header("Content-Length") ?? "0");
  if (declared > MAX_BODY_BYTES) fail("VALIDATION", { fields: ["(body)"] });
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) fail("VALIDATION", { fields: ["(body)"] });
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    fail("VALIDATION", { fields: ["(body)"] });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) fail("VALIDATION", validationDetails(parsed.error));
  return parsed.data;
}

export function readQuery<S extends z.ZodType>(c: Context<AppEnv>, schema: S): z.infer<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) fail("VALIDATION", validationDetails(parsed.error));
  return parsed.data;
}

/** Bookings → DTOs with items, "reviewed" flags and (for bookings still ahead and holding time) the calendar link. */
async function bookingDtos(c: Context<AppEnv>, ctx: ApiCtx, rows: readonly Booking[]) {
  const ids = rows.map((b) => b.id);
  const [items, reviewed, catalog] = await Promise.all([bookingItemsFor(ctx.db, ctx.tenant.id, ids), reviewedBookingIds(ctx.db, ctx.tenant.id, ids), ctx.source.catalog(ctx.tenant)]);
  return Promise.all(
    rows.map(async (b) =>
      bookingDto(b, items.get(b.id) ?? [], catalog, {
        reviewed: reviewed.has(b.id),
        icsUrl: b.endAt > ctx.now && occupiesTime(b.status, b.holdUntil, ctx.now) ? await icsUrl(c.env, b.id) : null,
      }),
    ),
  );
}

async function oneBookingDto(c: Context<AppEnv>, ctx: ApiCtx, b: Booking) {
  const [dto] = await bookingDtos(c, ctx, [b]);
  if (!dto) fail("INTERNAL");
  return dto;
}

export const clientRoutes = new Hono<AppEnv>();

clientRoutes.get("/me", async (c) => {
  const ctx = c.var.ctx;
  return c.json({ me: meDto(ctx, await findClientByTg(ctx.db, ctx.tenant.id, ctx.user.tgId), c.env.CONTACT_LINKS) });
});

clientRoutes.patch("/me", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, patchMeSchema);
  const phone = body.phone === undefined ? null : normalizePhone(body.phone);
  if (body.phone !== undefined && !phone) fail("VALIDATION", { fields: ["phone"] });
  if (body.lang && body.lang !== ctx.user.lang) {
    await setUserLang(ctx.db, ctx.user.tgId, body.lang);
    ctx.user = { ...ctx.user, lang: body.lang };
  }
  let client = await findClientByTg(ctx.db, ctx.tenant.id, ctx.user.tgId);
  if (body.name) {
    if (!client) client = await ensureClientForTg(ctx.db, ctx.tenant.id, { tgId: ctx.user.tgId, name: body.name, phone: ctx.user.phone, now: ctx.now });
    else if (client.name !== body.name) {
      await setClientName(ctx.db, ctx.tenant.id, client.id, body.name);
      client = { ...client, name: body.name };
    }
  }
  if (phone) {
    if (phone !== ctx.user.phone) {
      await setUserPhone(ctx.db, ctx.user.tgId, phone);
      ctx.user = { ...ctx.user, phone };
    }
    if (client && client.phone !== phone) await setClientPhone(ctx.db, ctx.tenant.id, client.id, phone);
  }
  return c.json({ me: meDto(ctx, client, c.env.CONTACT_LINKS) });
});

clientRoutes.get("/salon", async (c) => {
  const ctx = c.var.ctx;
  const [catalog, ratings] = await Promise.all([ctx.source.catalog(ctx.tenant), ctx.source.masterRatings(ctx.tenant, ctx.now)]);
  const body = JSON.stringify({ salon: salonDto(ctx, catalog, ratings) });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const etag = `W/"${toHex(digest).slice(0, 20)}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (c.req.header("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
});

/** The services and masters asked about, and the client's bookings being moved: their old time is free, their length is as booked. */
async function askedFor(ctx: ApiCtx, q: { services: string[]; master: string; move?: string; whole?: "1" }) {
  const catalog = await ctx.source.catalog(ctx.tenant);
  if (!q.move) return { req: slotRequest(catalog, q.services, q.master), moving: [] };
  const { booking } = await ownBooking(ctx, q.move);
  const moving = q.whole ? await visitBookings(ctx.db, ctx.tenant.id, booking) : [booking];
  return { req: slotRequest(catalog, q.services, q.master, { allowHidden: true, durationMin: Math.round((booking.endAt - booking.startAt) / MINUTE_MS) }), moving };
}

clientRoutes.get("/availability", rateLimit("read"), async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, availabilityQuerySchema);
  const { req, moving } = await askedFor(ctx, q);
  const { today, last } = bookableDays(ctx);
  const tz = ctx.tenant.timezone;
  const lastAsked = addDays(q.from, q.days - 1);
  const days: AvailabilityDayDto[] = [];
  // Busy time is loaded once, only for the part of the range clients can book.
  const loadFrom = diffDays(today, q.from) > 0 ? q.from : today;
  const loadTo = diffDays(lastAsked, last) > 0 ? lastAsked : last;
  const load = diffDays(loadFrom, loadTo) >= 0 ? withoutBookings(await loadBusy(ctx, req, dayRangeUtc(loadFrom, tz).from, dayRangeUtc(loadTo, tz).to), moving) : null;
  for (let i = 0; i < q.days; i++) {
    const date = addDays(q.from, i);
    days.push({ date, free: load ? daySlots(ctx, req, load, date).slots.length : 0 });
  }
  return c.json({ days });
});

clientRoutes.get("/slots/nearest", rateLimit("read"), async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, nearestQuerySchema);
  const req = slotRequest(await ctx.source.catalog(ctx.tenant), q.services, q.master);
  const slots = await nearestSlots(ctx, req, bookableDays(ctx).today, 3);
  return c.json({ slots: slots.map(toSlotDto) });
});

clientRoutes.get("/slots", rateLimit("read"), async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, slotsQuerySchema);
  const { req, moving } = await askedFor(ctx, q);
  const day = dayRangeUtc(q.date, ctx.tenant.timezone);
  const { slots } = daySlots(ctx, req, withoutBookings(await loadBusy(ctx, req, day.from, day.to), moving), q.date);
  const out: DaySlotsDto = { date: q.date, morning: [], afternoon: [], evening: [] };
  for (const s of slots) out[partOfDay(s.startAt, ctx.tenant.timezone)].push(toSlotDto(s));
  return c.json(out);
});

// ── Візит до кількох майстрів (decision 113) ────────────────────────────────

clientRoutes.get("/plans", rateLimit("read"), async (c) => c.json({ plans: await visitPlans(c.var.ctx, readQuery(c, plansQuerySchema)) }));

clientRoutes.post("/visits", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const { bookings, created } = await createClientVisit(ctx, await readJson(c, createVisitSchema));
  const payment = await finishCreate(c, bookings, created);
  return c.json({ bookings: await bookingDtos(c, ctx, bookings), payment }, created ? 201 : 200);
});

clientRoutes.post("/visits/:id/reschedule", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const moves = await rescheduleClientVisit(ctx, c.req.param("id"), await readJson(c, rescheduleVisitSchema));
  const first = moves[0];
  if (!first) fail("INTERNAL");
  await syncSheetLater(c, ...moves.map((m) => m.booking.id));
  await notifyLater(c, { kind: "rescheduled", ...first, moves }, "client");
  return c.json({
    bookings: await bookingDtos(
      c,
      ctx,
      moves.map((m) => m.booking),
    ),
  });
});

clientRoutes.post("/visits/:id/cancel", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const res = await cancelClientVisit(ctx, c.req.param("id"));
  const first = res.bookings[0];
  if (res.changed && first) {
    await syncSheetLater(c, ...res.bookings.map((b) => b.id));
    await settlePaymentLater(c, first);
    await notifyLater(c, { kind: "cancelled", booking: first, refundMinor: res.refundMinor, whole: true }, "client");
  }
  return c.json({ bookings: await bookingDtos(c, ctx, res.bookings), late: res.late, refundMinor: res.refundMinor });
});

/** After the booking rows: the bank page (or, if there is none, the rows are removed again), the sheet, the messages. */
async function finishCreate(c: Context<AppEnv>, bookings: readonly Booking[], created: boolean): Promise<{ pageUrl: string } | null> {
  const ctx = c.var.ctx;
  const booking = bookings[0];
  if (!booking) fail("INTERNAL");
  let payment: { pageUrl: string } | null = null;
  if (booking.status === "pending_payment" && occupiesTime(booking.status, booking.holdUntil, ctx.now)) {
    try {
      payment = { pageUrl: await openInvoice(payDeps(c.env, ctx.db, ctx.now), ctx.tenant, booking, ctx.user.lang) };
    } catch (e) {
      // R7: no bank page → no booking, its time is free again at once.
      if (created) await dropUnpaidBooking(ctx.db, ctx.tenant.id, booking);
      throw e;
    }
  }
  if (created) await syncSheetLater(c, ...bookings.map((b) => b.id));
  if (created) await notifyLater(c, { kind: "created", booking }, "client");
  return payment;
}

clientRoutes.post("/bookings", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const { booking, created } = await createClientBooking(ctx, await readJson(c, createBookingSchema));
  const payment = await finishCreate(c, [booking], created);
  return c.json({ booking: await oneBookingDto(c, ctx, booking), payment }, created ? 201 : 200);
});

// ── Оплата (F-C3) ───────────────────────────────────────────────────────────

clientRoutes.post("/bookings/:id/pay", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const { booking } = await ownBooking(ctx, c.req.param("id"));
  const pageUrl = await openInvoice(payDeps(c.env, ctx.db, ctx.now), ctx.tenant, booking, ctx.user.lang);
  return c.json({ pageUrl, holdUntil: booking.holdUntil });
});

clientRoutes.get("/bookings/:id/payment", rateLimit("read"), async (c) => {
  const ctx = c.var.ctx;
  const { booking, client } = await ownBooking(ctx, c.req.param("id"));
  const deps = payDeps(c.env, ctx.db, ctx.now);
  const { dto, events } = await paymentState(deps, ctx.tenant, booking, client);
  await inBackground(c, tell(deps, ctx.tenant.id, events));
  return c.json(dto);
});

clientRoutes.post("/bookings/:id/pay-onsite", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const { booking, client } = await ownBooking(ctx, c.req.param("id"));
  const fresh = await payOnsite(payDeps(c.env, ctx.db, ctx.now), ctx.tenant, booking, client);
  await syncSheetLater(c, ...(await visitBookings(ctx.db, ctx.tenant.id, fresh)).map((b) => b.id));
  await notifyLater(c, { kind: "created", booking: fresh }, "client");
  return c.json({ booking: await oneBookingDto(c, ctx, fresh) });
});

clientRoutes.get("/bookings/my", async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, myBookingsQuerySchema);
  const client = await findClientByTg(ctx.db, ctx.tenant.id, ctx.user.tgId);
  const rows = client ? await clientBookings(ctx.db, ctx.tenant.id, client.id, q.tab, ctx.now) : [];
  const own = await bookingDtos(c, ctx, rows);
  const history = q.tab === "past" ? await ctx.source.visitorHistory(ctx.tenant) : [];
  if (history.length === 0) return c.json({ bookings: own });
  const catalog = await ctx.source.catalog(ctx.tenant);
  return c.json({ bookings: [...own, ...history.map((b) => historyDto(b, catalog))].sort((a, b) => b.startAt - a.startAt) });
});

clientRoutes.post("/bookings/:id/reschedule", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, rescheduleSchema);
  const { booking, before } = await rescheduleClientBooking(ctx, c.req.param("id"), body);
  await syncSheetLater(c, booking.id);
  await notifyLater(c, { kind: "rescheduled", booking, before }, "client");
  return c.json({ booking: await oneBookingDto(c, ctx, booking) });
});

clientRoutes.post("/bookings/:id/cancel", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  // One service of a visit can be given up only once the visit is paid for: the invoice is for all of them.
  const own = (await ownBooking(ctx, c.req.param("id"))).booking;
  if (own.groupId && own.status === "pending_payment") fail("VALIDATION", { fields: ["status"] });
  const res = await cancelClientBooking(ctx, c.req.param("id"));
  if (res.changed) await syncSheetLater(c, res.booking.id);
  if (res.changed) await settlePaymentLater(c, res.booking);
  if (res.changed) await notifyLater(c, { kind: "cancelled", booking: res.booking, refundMinor: res.refundMinor }, "client");
  return c.json({ booking: await oneBookingDto(c, ctx, res.booking), late: res.late, refundMinor: res.refundMinor });
});

clientRoutes.post("/bookings/:id/review", rateLimit("write"), async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, reviewSchema);
  const { created, booking } = await reviewClientBooking(ctx, c.req.param("id"), body);
  if (created && body.rating <= 3) await notifyLater(c, { kind: "reviewLow", booking, rating: body.rating, comment: body.comment ? body.comment : null }, "client");
  return c.json({ ok: true }, created ? 201 : 200);
});
