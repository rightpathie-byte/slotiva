// «Майстер не може працювати» (E2, F-A8). Preview: which bookings the period touches and who could take each one.
// Apply: the period becomes time off first (no new bookings get in), then the decisions, one by one — each result is
// reported separately, so one conflict does not undo the rest. The Mini App sends decisions in small portions
// (MAX_DECISIONS, Free plan limits) and repeats the same period: the time off is written only once.
import type { z } from "zod";
import {
  TIME_HOLDING_STATUSES,
  type unavailableApplySchema,
  type UnavailableApplyDto,
  type UnavailablePreviewDto,
  type UnavailableReason,
  type TimeOffKind,
} from "../../../shared/types";
import type { NotifyEvent } from "../../bot/notify";
import { newId } from "../../core/ids";
import { dayRangeUtc, diffDays, localDate, MINUTE_MS } from "../../core/time";
import type { TimeWindow } from "../../data/types";
import { addTimeOff, timeOffFor } from "../../db/repos/catalog";
import { telegramClientIds } from "../../db/repos/clients";
import type { Booking } from "../../db/schema";
import { ApiError, fail } from "../errors";
import { loadAdminTime, salonCancel, salonTransfer, timeIssue, type ActionCtx } from "./actions";
import { adminBookingDto } from "./dto";

/** The longest period, as for time off. */
const MAX_DAYS = 62;

/** Clients never see the reason; the schedule shows the kind. */
const KIND: Record<UnavailableReason, TimeOffKind> = { sick: "sick", personal: "dayoff", other: "blocked" };

function periodOf(ctx: ActionCtx, from: string, to: string): TimeWindow {
  const tz = ctx.tenant.timezone;
  const span = diffDays(from, to);
  if (span < 0 || span >= MAX_DAYS || diffDays(localDate(ctx.now, tz), to) < 0) fail("VALIDATION", { fields: ["to"] });
  return { from: dayRangeUtc(from, tz).from, to: dayRangeUtc(to, tz).to };
}

/** The master's bookings of the period that have not started yet. */
async function affected(ctx: ActionCtx, masterId: string, period: TimeWindow) {
  // A visit that starts the evening before may run into the period.
  const rows = await ctx.source.bookingsForSchedule(ctx.tenant, { from: period.from - 12 * 60 * MINUTE_MS, to: period.to }, masterId);
  return rows.filter((b) => b.startAt > ctx.now && b.endAt > period.from && (TIME_HOLDING_STATUSES as readonly string[]).includes(b.status));
}

export async function previewUnavailable(ctx: ActionCtx, masterId: string, from: string, to: string): Promise<UnavailablePreviewDto> {
  const period = periodOf(ctx, from, to);
  const catalog = await ctx.source.catalog(ctx.tenant);
  if (!catalog.masters.some((m) => m.id === masterId)) fail("NOT_FOUND");
  const list = await affected(ctx, masterId, period);
  if (list.length === 0) return { bookings: [] };
  const others = catalog.masters.filter((m) => m.id !== masterId && m.visible);
  const [load, withTelegram] = await Promise.all([
    loadAdminTime(ctx, others.map((m) => m.id), { from: list[0]!.startAt, to: period.to }, catalog),
    telegramClientIds(ctx.db, ctx.tenant.id, list.map((b) => b.clientId)),
  ]);
  return {
    bookings: list.map((b) => ({
      booking: adminBookingDto(b),
      // A demo visit of a made-up client can only be cancelled.
      masters: b.synthetic
        ? []
        : others.filter((m) => b.items.every((i) => m.serviceIds.includes(i.serviceId)) && timeIssue(ctx, load, m.id, b.startAt, b.endAt) === null).map((m) => m.id),
      notified: b.synthetic || withTelegram.has(b.clientId),
    })),
  };
}

type ApplyInput = z.infer<typeof unavailableApplySchema>;

export async function applyUnavailable(ctx: ActionCtx, masterId: string, input: ApplyInput): Promise<{ out: UnavailableApplyDto; events: NotifyEvent[]; cancelled: Booking[] }> {
  const period = periodOf(ctx, input.from, input.to);
  const catalog = await ctx.source.catalog(ctx.tenant);
  if (!catalog.masters.some((m) => m.id === masterId)) fail("NOT_FOUND");
  const existing = await timeOffFor(ctx.db, ctx.tenant.id, [masterId], period);
  if (!existing.some((o) => o.startAt <= period.from && o.endAt >= period.to)) {
    await addTimeOff(ctx.db, ctx.tenant.id, { id: newId(), masterId, startAt: period.from, endAt: period.to, kind: KIND[input.reason], note: null });
  }
  const results: UnavailableApplyDto["results"] = [];
  const events: NotifyEvent[] = [];
  const cancelled: Booking[] = [];
  for (const d of input.decisions) {
    try {
      if (d.action === "transfer") {
        const booking = await salonTransfer(ctx, d.bookingId, { version: d.version, from: masterId, to: d.toMaster });
        events.push({ kind: "masterChanged", booking, oldMasterId: masterId });
      } else {
        const res = await salonCancel(ctx, d.bookingId, d.version, { master: masterId });
        if (res.booking) {
          cancelled.push(res.booking);
          events.push({ kind: "masterAway", booking: res.booking, refundMinor: res.refundMinor, whole: res.whole });
        }
      }
      results.push({ bookingId: d.bookingId, ok: true });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      results.push({ bookingId: d.bookingId, ok: false, code: e.code });
    }
  }
  return { out: { results }, events, cancelled };
}
