// /api/admin/* (06-architecture §7.3), stage 6 part A: schedule, booking card and actions, manual booking,
// blocked time, client search, invites. The role guard (requireAdmin) sits in ../index.ts.
import { Hono, type Context } from "hono";
import {
  adminCancelSchema,
  adminCreateBookingSchema,
  adminCreateVisitSchema,
  adminRescheduleSchema,
  adminScheduleQuerySchema,
  clientSearchSchema,
  timeOffSchema,
  unavailableApplySchema,
  unavailablePreviewSchema,
  versionSchema,
  type AdminBookingCardDto,
  type AdminClientCardDto,
  type AdminClientDto,
  type AdminScheduleDto,
  type InviteDto,
} from "../../../shared/types";
import { botApi } from "../../bot/notify";
import { sendMessage } from "../../bot/send";
import { SYN_CLIENT_PREFIX } from "../../core/demo/synthetic";
import { newId } from "../../core/ids";
import { dayRangeUtc, diffDays, MINUTE_MS } from "../../core/time";
import { bookingItemsFor, clientHistory, getBooking, visitBookings } from "../../db/repos/bookings";
import { addTimeOff, deleteTimeOff, timeOffFor } from "../../db/repos/catalog";
import { clientCardRows, clientRow, resetClientCounters, searchClients, setClientBlocked, type ClientRow } from "../../db/repos/clients";
import { createInvite } from "../../db/repos/invites";
import type { Booking } from "../../db/schema";
import { botStartLink } from "../../env";
import { masterNameOf, type SyntheticClient } from "../../data/types";
import { buildReminder } from "../../scheduler/jobs/reminder";
import { loadVisits } from "../../scheduler/load";
import { notifyAllLater, notifyLater, settlePaymentLater, syncSheetLater } from "../background";
import { requireDemo } from "../auth";
import { readJson, readQuery } from "../client";
import type { ApiCtx, AppEnv } from "../context";
import { fail } from "../errors";
import { catalogRoutes } from "./catalog";
import { applyUnavailable, previewUnavailable } from "./unavailable";
import { approve, createAdminBooking, createAdminVisit, markVisit, salonCancel, salonReschedule, syntheticBooking } from "./actions";
import { settingsRoutes } from "./settings";
import { sheetsRoutes } from "./sheets";
import { statsRoutes } from "./stats";
import { adminBookingDto, adminMasterDto, bookingRowDto, dayRangeDto, timeOffDto } from "./dto";

/** Invite links live 7 days (F-A6, AC-07). */
export const INVITE_TTL_MS = 7 * 24 * 60 * MINUTE_MS;
/** Longest schedule window: a week view plus margin. */
const MAX_SCHEDULE_DAYS = 31;
/** Clients in one answer. */
const MAX_CLIENTS = 30;

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.route("/", catalogRoutes);
adminRoutes.route("/", statsRoutes);
adminRoutes.route("/", settingsRoutes);
adminRoutes.route("/", sheetsRoutes);

// ── Розклад ─────────────────────────────────────────────────────────────────

adminRoutes.get("/schedule", async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, adminScheduleQuerySchema);
  const span = diffDays(q.from, q.to);
  if (span < 0 || span >= MAX_SCHEDULE_DAYS) fail("VALIDATION", { fields: ["to"] });
  const tz = ctx.tenant.timezone;
  const window = { from: dayRangeUtc(q.from, tz).from, to: dayRangeUtc(q.to, tz).to };
  const catalog = await ctx.source.catalog(ctx.tenant);
  const masterIds = catalog.masters.map((m) => m.id);
  const [rows, off] = await Promise.all([ctx.source.bookingsForSchedule(ctx.tenant, window), timeOffFor(ctx.db, ctx.tenant.id, masterIds, window)]);
  const out: AdminScheduleDto = {
    from: q.from,
    to: q.to,
    bufferMin: ctx.settings.bufferMin,
    masters: catalog.masters.map(adminMasterDto),
    hours: catalog.hours.map(dayRangeDto),
    breaks: catalog.breaks.map(dayRangeDto),
    timeOff: off.map(timeOffDto),
    bookings: rows.map(adminBookingDto),
  };
  return c.json(out);
});

// ── Картка запису ───────────────────────────────────────────────────────────

function clientDto(r: ClientRow): AdminClientDto {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    username: r.username,
    hasTelegram: r.tgId !== null,
    visits: Number(r.visits),
    noShows: r.noShows,
    lateCancels: r.lateCancels,
    blocked: r.blocked,
  };
}

/** hasTelegram: otherwise the card would say «Лише телефон», and there is no phone either. */
function syntheticClientDto(s: SyntheticClient): AdminClientDto {
  return { id: s.id, name: s.name, phone: null, username: null, hasTelegram: true, visits: s.visits, noShows: s.noShows, lateCancels: 0, blocked: false, synthetic: true };
}

adminRoutes.get("/bookings/:id", async (c) => {
  const ctx = c.var.ctx;
  const id = c.req.param("id");
  const syn = await syntheticBooking(ctx, id);
  if (syn) {
    const who = (await ctx.source.syntheticClients(ctx.tenant)).find((x) => x.id === syn.clientId);
    const card: AdminBookingCardDto = {
      booking: { ...adminBookingDto(syn), paymentMode: "onsite", lateCancel: false, cancelDeadlineAt: syn.startAt },
      client: who
        ? syntheticClientDto(who)
        : { id: syn.clientId, name: syn.clientName, phone: null, username: null, hasTelegram: true, visits: 0, noShows: 0, lateCancels: 0, blocked: false, synthetic: true },
      history: (who?.bookings ?? []).filter((h) => h.id !== id).slice(0, 10),
      visit: [],
    };
    return c.json(card);
  }
  const b = await getBooking(ctx.db, ctx.tenant.id, id);
  if (!b) fail("NOT_FOUND");
  const others = (await visitBookings(ctx.db, ctx.tenant.id, b)).filter((x) => x.id !== b.id);
  const [row, history, items] = await Promise.all([
    clientRow(ctx.db, ctx.tenant.id, b.clientId),
    clientHistory(ctx.db, ctx.tenant.id, b.clientId),
    bookingItemsFor(
      ctx.db,
      ctx.tenant.id,
      [b, ...others].map((x) => x.id),
    ),
  ]);
  if (!row) fail("NOT_FOUND");
  const card: AdminBookingCardDto = {
    booking: { ...bookingRowDto(b, items.get(b.id) ?? [], row), paymentMode: b.paymentMode, lateCancel: b.lateCancel, cancelDeadlineAt: b.cancelDeadlineAt },
    client: clientDto(row),
    history: history
      .filter((h) => h.id !== b.id)
      .slice(0, 10)
      .map((h) => ({ id: h.id, startAt: h.startAt, status: h.status, masterId: h.masterId, services: h.services })),
    visit: others.map((x) => ({
      id: x.id,
      startAt: x.startAt,
      endAt: x.endAt,
      status: x.status,
      masterId: x.masterId,
      services: (items.get(x.id) ?? []).map((i) => ({ uk: i.nameUk, en: i.nameEn })),
      totalMinor: x.totalMinor,
      prepayMinor: x.prepayMinor,
    })),
  };
  return c.json(card);
});

// ── Дії ─────────────────────────────────────────────────────────────────────

/** The booking as the schedule shows it after an action (synthetic: re-read from the source). */
async function freshDto(c: Context<AppEnv>, id: string) {
  const ctx = c.var.ctx;
  const syn = await syntheticBooking(ctx, id);
  if (syn) return adminBookingDto(syn);
  const b = await getBooking(ctx.db, ctx.tenant.id, id);
  if (!b) fail("NOT_FOUND");
  const [row, items] = await Promise.all([
    clientRow(ctx.db, ctx.tenant.id, b.clientId),
    bookingItemsFor(ctx.db, ctx.tenant.id, [b.id]),
  ]);
  return bookingRowDto(b, items.get(b.id) ?? [], row);
}

/** Rows of the whole visit: cancelling or approving may have changed all of them. A demo visit has no row. */
async function syncVisitLater(c: Context<AppEnv>, b: Booking | null): Promise<void> {
  if (!b) return;
  const { db, tenant } = c.var.ctx;
  await syncSheetLater(c, ...(await visitBookings(db, tenant.id, b)).map((x) => x.id));
}

adminRoutes.post("/bookings/:id/arrived", async (c) => {
  const { version } = await readJson(c, versionSchema);
  const res = await markVisit(c.var.ctx, c.req.param("id"), "arrived", version);
  await syncSheetLater(c, c.req.param("id"));
  return c.json({ booking: await freshDto(c, c.req.param("id")), noShows: res.noShows });
});

adminRoutes.post("/bookings/:id/no-show", async (c) => {
  const { version } = await readJson(c, versionSchema);
  const res = await markVisit(c.var.ctx, c.req.param("id"), "no-show", version);
  await syncSheetLater(c, c.req.param("id"));
  return c.json({ booking: await freshDto(c, c.req.param("id")), noShows: res.noShows });
});

adminRoutes.post("/bookings/:id/cancel", async (c) => {
  const { version, scope } = await readJson(c, adminCancelSchema);
  const res = await salonCancel(c.var.ctx, c.req.param("id"), version, { visit: scope === "visit" });
  await syncVisitLater(c, res.booking);
  if (res.booking) await settlePaymentLater(c, res.booking);
  if (res.booking) await notifyLater(c, { kind: "cancelled", booking: res.booking, refundMinor: res.refundMinor, whole: res.whole }, "admin");
  return c.json({ booking: await freshDto(c, c.req.param("id")), refundMinor: res.refundMinor });
});

adminRoutes.post("/bookings/:id/decline", async (c) => {
  const { version } = await readJson(c, versionSchema);
  const res = await salonCancel(c.var.ctx, c.req.param("id"), version, { declined: true });
  await syncVisitLater(c, res.booking);
  if (res.booking) await settlePaymentLater(c, res.booking);
  if (res.booking) await notifyLater(c, { kind: "declined", booking: res.booking, refundMinor: res.refundMinor }, "admin");
  return c.json({ booking: await freshDto(c, c.req.param("id")) });
});

adminRoutes.post("/bookings/:id/approve", async (c) => {
  const { version } = await readJson(c, versionSchema);
  const booking = await approve(c.var.ctx, c.req.param("id"), version);
  await syncVisitLater(c, booking);
  await notifyLater(c, { kind: "approved", booking }, "admin");
  return c.json({ booking: await freshDto(c, booking.id) });
});

adminRoutes.post("/bookings/:id/reschedule", async (c) => {
  const body = await readJson(c, adminRescheduleSchema);
  const { booking, before } = await salonReschedule(c.var.ctx, c.req.param("id"), body);
  await syncSheetLater(c, booking.id);
  await notifyLater(c, { kind: "rescheduled", booking, before }, "admin");
  return c.json({ booking: await freshDto(c, booking.id) });
});

/** Demo only (F-D5): MSG-R24 right now instead of a day before the visit. The planned reminders stay as they are. */
adminRoutes.post("/bookings/:id/remind-now", requireDemo, async (c) => {
  const ctx = c.var.ctx;
  const b = await getBooking(ctx.db, ctx.tenant.id, c.req.param("id"));
  if (!b) fail("NOT_FOUND");
  if (b.status !== "confirmed" || b.startAt <= ctx.now) fail("VALIDATION", { fields: ["status"] });
  const visit = (await loadVisits(ctx.db, [b.id])).get(b.id);
  const m = visit ? buildReminder(c.env, "reminder24", visit, ctx.now) : null;
  if (!m) fail("VALIDATION", { fields: ["client"] }); // booked by phone, or the bot is blocked
  const res = await sendMessage({ api: botApi(c.env), db: ctx.db }, m.tgId, m.text, { reply_markup: m.kb });
  if (!res.ok) fail("INTERNAL");
  return c.json({ ok: true });
});

// ── Ручний запис ────────────────────────────────────────────────────────────

adminRoutes.post("/bookings", async (c) => {
  const body = await readJson(c, adminCreateBookingSchema);
  const { booking, created } = await createAdminBooking(c.var.ctx, body);
  if (created) await syncSheetLater(c, booking.id);
  if (created) await notifyLater(c, { kind: "created", booking }, "admin");
  return c.json({ booking: await freshDto(c, booking.id) }, created ? 201 : 200);
});

/** Several masters in one visit (decision 124). One message and one `group_id`, as when the client books. */
adminRoutes.post("/visits", async (c) => {
  const { bookings, created } = await createAdminVisit(c.var.ctx, await readJson(c, adminCreateVisitSchema));
  const first = bookings[0];
  if (created && first) {
    await syncSheetLater(c, ...bookings.map((b) => b.id));
    await notifyLater(c, { kind: "created", booking: first }, "admin");
  }
  return c.json({ bookings: await Promise.all(bookings.map((b) => freshDto(c, b.id))) }, created ? 201 : 200);
});

// ── Закрити час ─────────────────────────────────────────────────────────────

adminRoutes.post("/masters/:id/time-off", async (c) => {
  const ctx = c.var.ctx;
  const masterId = c.req.param("id");
  const body = await readJson(c, timeOffSchema);
  const catalog = await ctx.source.catalog(ctx.tenant);
  if (!catalog.masters.some((m) => m.id === masterId)) fail("NOT_FOUND");
  // F-A4: bookings inside the period must be moved or cancelled first.
  const busy = await ctx.source.busyIntervals(ctx.tenant, [masterId], { from: body.startAt, to: body.endAt }, ctx.now);
  const inside = busy.filter((b) => b.startAt < body.endAt && b.endAt > body.startAt);
  if (inside.length > 0) fail("HAS_BOOKINGS", { n: inside.length });
  const row = await addTimeOff(ctx.db, ctx.tenant.id, {
    id: newId(),
    masterId,
    startAt: body.startAt,
    endAt: body.endAt,
    kind: body.kind,
    note: body.note ? body.note : null,
  });
  return c.json({ timeOff: timeOffDto(row) }, 201);
});

adminRoutes.delete("/masters/:id/time-off/:offId", async (c) => {
  const ctx = c.var.ctx;
  if (!(await deleteTimeOff(ctx.db, ctx.tenant.id, c.req.param("offId")))) fail("NOT_FOUND");
  return c.json({ ok: true });
});

// ── Майстер не може працювати (F-A8, E2) ────────────────────────────────────

adminRoutes.post("/masters/:id/unavailable/preview", async (c) => {
  const body = await readJson(c, unavailablePreviewSchema);
  return c.json(await previewUnavailable(c.var.ctx, c.req.param("id"), body.from, body.to));
});

adminRoutes.post("/masters/:id/unavailable/apply", async (c) => {
  const body = await readJson(c, unavailableApplySchema);
  const { out, events, cancelled } = await applyUnavailable(c.var.ctx, c.req.param("id"), body);
  await syncSheetLater(c, ...out.results.filter((r) => r.ok).map((r) => r.bookingId));
  for (const b of cancelled) {
    if (b.groupId) await syncVisitLater(c, b);
    await settlePaymentLater(c, b);
  }
  await notifyAllLater(c, events, "admin");
  return c.json(out);
});

// ── Клієнти (A-12) ──────────────────────────────────────────────────────────

adminRoutes.get("/clients", async (c) => {
  const ctx = c.var.ctx;
  const { q } = readQuery(c, clientSearchSchema);
  const [rows, synthetic] = await Promise.all([searchClients(ctx.db, ctx.tenant.id, q, MAX_CLIENTS), ctx.source.syntheticClients(ctx.tenant)]);
  const text = q.trim().toLowerCase();
  const more = synthetic.filter((s) => s.name.toLowerCase().includes(text)).slice(0, Math.max(0, MAX_CLIENTS - rows.length));
  return c.json({ clients: [...rows.map(clientDto), ...more.map(syntheticClientDto)] });
});

async function clientCard(ctx: ApiCtx, id: string): Promise<AdminClientCardDto> {
  if (id.startsWith(SYN_CLIENT_PREFIX)) {
    const [list, cat] = await Promise.all([ctx.source.syntheticClients(ctx.tenant), ctx.source.catalog(ctx.tenant)]);
    const s = list.find((x) => x.id === id);
    if (!s) fail("NOT_FOUND");
    return {
      client: { ...syntheticClientDto(s), botBlocked: false },
      spentMinor: s.spentMinor,
      bookings: s.bookings.map(({ masterId, ...b }) => ({ ...b, masterName: masterNameOf(cat, masterId) })),
      reviews: s.reviews.map(({ masterId, ...r }) => ({ ...r, comment: null, masterName: masterNameOf(cat, masterId) })),
    };
  }
  const row = await clientRow(ctx.db, ctx.tenant.id, id);
  if (!row) fail("NOT_FOUND");
  const [card, catalog] = await Promise.all([clientCardRows(ctx.db, ctx.tenant.id, id), ctx.source.catalog(ctx.tenant)]);
  const items = await bookingItemsFor(
    ctx.db,
    ctx.tenant.id,
    card.bookings.map((b) => b.id),
  );
  return {
    client: { ...clientDto(row), botBlocked: card.botBlocked },
    spentMinor: card.spentMinor,
    bookings: card.bookings.map((b) => ({
      id: b.id,
      startAt: b.startAt,
      status: b.status,
      masterName: masterNameOf(catalog, b.masterId),
      totalMinor: b.totalMinor,
      services: (items.get(b.id) ?? []).map((i) => ({ uk: i.nameUk, en: i.nameEn })),
    })),
    reviews: card.reviews.map((r) => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, masterName: masterNameOf(catalog, r.masterId) })),
  };
}

adminRoutes.get("/clients/:id", async (c) => c.json(await clientCard(c.var.ctx, c.req.param("id"))));

adminRoutes.post("/clients/:id/:action{block|unblock|reset-counters}", async (c) => {
  const ctx = c.var.ctx;
  const id = c.req.param("id");
  const action = c.req.param("action");
  if (action === "reset-counters") await resetClientCounters(ctx.db, ctx.tenant.id, id);
  else await setClientBlocked(ctx.db, ctx.tenant.id, id, action === "block");
  return c.json(await clientCard(ctx, id));
});

// ── Запрошення (A-12) ───────────────────────────────────────────────────────

adminRoutes.post("/masters/:id/invite", async (c) => {
  const ctx = c.var.ctx;
  const masterId = c.req.param("id");
  const catalog = await ctx.source.catalog(ctx.tenant);
  if (!catalog.masters.some((m) => m.id === masterId)) fail("NOT_FOUND");
  const inv = await createInvite(ctx.db, ctx.tenant.id, { role: "master", masterId, expiresAt: ctx.now + INVITE_TTL_MS });
  const out: InviteDto = { link: botStartLink(c.env, `inv_m_${inv.token}`), expiresAt: inv.expiresAt };
  return c.json(out, 201);
});

adminRoutes.post("/admins/invite", async (c) => {
  const ctx = c.var.ctx;
  const inv = await createInvite(ctx.db, ctx.tenant.id, { role: "admin", masterId: null, expiresAt: ctx.now + INVITE_TTL_MS });
  const out: InviteDto = { link: botStartLink(c.env, `inv_a_${inv.token}`), expiresAt: inv.expiresAt };
  return c.json(out, 201);
});

