// Free time for the client API: loads what core/slots needs (catalog, busy time, time off) and runs it.
// The algorithm itself is the pure computeSlots (06-architecture §9.2).
import type { SlotDto } from "../../shared/types";
import { computeSlots, type Slot, type SlotMaster } from "../core/slots";
import { addDays, dayRangeUtc, diffDays, localDate, MINUTE_MS, utcToLocal, weekday } from "../core/time";
import type { BusyInterval, Catalog, CatalogMaster, CatalogService } from "../data/types";
import { timeOffFor, type TimeOffRow } from "../db/repos/catalog";
import type { ApiCtx } from "./context";
import { fail } from "./errors";

/** What a slot request is about: the services and the masters who can do all of them. */
export interface SlotRequest {
  catalog: Catalog;
  services: CatalogService[];
  durationMin: number;
  /** One master, or every eligible master for "any". */
  masters: CatalogMaster[];
}

/**
 * Services + master choice → SlotRequest. Unknown or hidden services, or a master who can't do them all → VALIDATION.
 * `allowHidden`: rescheduling keeps the booked services even if the salon hid them since (E10).
 */
export function slotRequest(catalog: Catalog, serviceIds: readonly string[], master: string, opts: { allowHidden?: boolean; durationMin?: number } = {}): SlotRequest {
  const services: CatalogService[] = [];
  for (const id of serviceIds) {
    const s = catalog.services.find((x) => x.id === id && (x.visible || opts.allowHidden));
    if (!s) fail("VALIDATION", { fields: ["services"] });
    services.push(s);
  }
  const eligible = catalog.masters.filter(
    (m) => (m.visible || (opts.allowHidden && m.id === master)) && serviceIds.every((id) => m.serviceIds.includes(id)),
  );
  const masters = master === "any" ? eligible : eligible.filter((m) => m.id === master);
  if (masters.length === 0) fail("VALIDATION", { fields: ["master"] });
  const durationMin = opts.durationMin ?? services.reduce((sum, s) => sum + s.durationMin, 0);
  return { catalog, services, durationMin, masters };
}

export interface Load {
  busy: BusyInterval[];
  timeOff: TimeOffRow[];
}

/** Busy time and time off of the request's masters around [from, to). */
export async function loadBusy(ctx: ApiCtx, req: Pick<SlotRequest, "masters">, from: number, to: number): Promise<Load> {
  const ids = req.masters.map((m) => m.id);
  // A booking just outside the window still blocks its buffer inside it.
  const pad = ctx.settings.bufferMin * MINUTE_MS + 24 * 60 * MINUTE_MS;
  const window = { from: from - pad, to: to + pad };
  const [busy, timeOff] = await Promise.all([ctx.source.busyIntervals(ctx.tenant, ids, window, ctx.now), timeOffFor(ctx.db, ctx.tenant.id, ids, window)]);
  return { busy, timeOff };
}

/** Bookings being moved do not stand in their own way (OV-04): each is dropped from the busy list once. */
export function withoutBookings(load: Load, moving: readonly { masterId: string; startAt: number; endAt: number }[]): Load {
  const busy = [...load.busy];
  for (const m of moving) {
    const i = busy.findIndex((b) => b.masterId === m.masterId && b.startAt === m.startAt && b.endAt === m.endAt);
    if (i >= 0) busy.splice(i, 1);
  }
  return { ...load, busy };
}

/** The masters' day as the slot algorithm needs it: hours, breaks, time off and bookings. */
export function slotMasters(ctx: ApiCtx, catalog: Catalog, masters: readonly CatalogMaster[], load: Load, date: string, opts: { ignoreBusy?: boolean } = {}): SlotMaster[] {
  const wd = weekday(date);
  const day = dayRangeUtc(date, ctx.tenant.timezone);
  return masters.map((m) => {
    const busy = load.busy.filter((b) => b.masterId === m.id);
    return {
      id: m.id,
      hours: catalog.hours.filter((h) => h.masterId === m.id && h.weekday === wd).map((h) => ({ startMin: h.startMin, endMin: h.endMin })),
      breaks: catalog.breaks.filter((b) => b.masterId === m.id && b.weekday === wd).map((b) => ({ startMin: b.startMin, endMin: b.endMin })),
      timeOff: load.timeOff.filter((o) => o.masterId === m.id).map((o) => ({ startAt: o.startAt, endAt: o.endAt })),
      busy: opts.ignoreBusy ? [] : busy.map((b) => ({ startAt: b.startAt, endAt: b.endAt })),
      bookingsToday: busy.filter((b) => b.startAt >= day.from && b.startAt < day.to).length,
      sort: m.sort,
    };
  });
}

/** computeSlots for one local day. `ignoreBusy`: only working hours, breaks and time off (to tell OUT_OF_HOURS apart). */
export function daySlots(ctx: ApiCtx, req: SlotRequest, load: Load, date: string, opts: { ignoreBusy?: boolean } = {}): { slots: Slot[]; masters: SlotMaster[] } {
  const masters = slotMasters(ctx, req.catalog, req.masters, load, date, opts);
  const s = ctx.settings;
  const slots = computeSlots({
    date,
    tz: ctx.tenant.timezone,
    now: ctx.now,
    durationMin: req.durationMin,
    rules: { stepMin: s.slotStepMin, bufferMin: s.bufferMin, minLeadMin: s.minLeadMin, horizonDays: s.horizonDays },
    masters,
  });
  return { slots, masters };
}

export function toSlotDto(s: Slot): SlotDto {
  return { startAt: s.startAt, masterIds: s.masterIds };
}

/** Today in the salon and the last day clients may book. */
export function bookableDays(ctx: ApiCtx): { today: string; last: string } {
  const today = localDate(ctx.now, ctx.tenant.timezone);
  return { today, last: addDays(today, ctx.settings.horizonDays) };
}

/**
 * Up to `count` free slots from `fromDate` on. With `around`, slots of the first day are ordered by distance from it
 * (alternatives on SLOT_TAKEN, E1); later days in time order. Busy time is loaded once for the whole range.
 */
export async function nearestSlots(ctx: ApiCtx, req: SlotRequest, fromDate: string, count: number, around?: number, preloaded?: Load): Promise<Slot[]> {
  const { today, last } = bookableDays(ctx);
  const start = diffDays(today, fromDate) < 0 ? today : fromDate;
  if (diffDays(start, last) < 0) return [];
  const tz = ctx.tenant.timezone;
  const load = preloaded ?? (await loadBusy(ctx, req, dayRangeUtc(start, tz).from, dayRangeUtc(last, tz).to));
  const out: Slot[] = [];
  for (let date = start; diffDays(date, last) >= 0 && out.length < count; date = addDays(date, 1)) {
    let { slots } = daySlots(ctx, req, load, date);
    if (around !== undefined && date === start) slots = [...slots].sort((a, b) => Math.abs(a.startAt - around) - Math.abs(b.startAt - around));
    out.push(...slots.slice(0, count - out.length));
  }
  return out;
}

/** Morning < 12:00 ≤ afternoon < 17:00 ≤ evening (04-flows S-TIME). */
export function partOfDay(startAt: number, tz: string): "morning" | "afternoon" | "evening" {
  const minute = utcToLocal(startAt, tz).minute;
  return minute < 12 * 60 ? "morning" : minute < 17 * 60 ? "afternoon" : "evening";
}
