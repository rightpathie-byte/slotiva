// Salon statistics (A-09): pure math over the bookings and reviews of a period and of the one before it.
// Definitions (decision 69):
// - visits    = bookings that were not cancelled and did not expire (no-shows included) — what the schedule shows;
// - revenue   = paid online + still due at the salon for visits that took place or are planned;
// - cancelled = share of cancelled bookings among visits + cancelled;
// - no-shows  = share among visits that are already over;
// - load      = booked minutes / working minutes (hours − breaks − time off).
import type { BookingStatus, Localized } from "../../shared/types";
import { byId as byIdOrder } from "./ids";
import { occupiesTime, subtractRanges } from "./slots";
import { addDays, DAY_MINUTES, diffDays, localDays, localToUtc, MINUTE_MS } from "./time";

export interface StatsBookingInput {
  masterId: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  holdUntil: number | null;
  totalMinor: number;
  /** Paid online minus refunds. */
  paidMinor: number;
  services: readonly { readonly id: string; readonly name: Localized }[];
}

export interface DayRangeInput {
  masterId: string;
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface StatsFigures {
  bookings: number;
  revenueMinor: number;
  paidMinor: number;
  /** null = nothing to count from. */
  avgCheckMinor: number | null;
  cancelPct: number | null;
  noShowPct: number | null;
  rating: number | null;
}

/** Longest period: two of them (this and the previous) are read at once within the Free plan's CPU time. */
export const MAX_STATS_DAYS = 62;
const TOP_SERVICES = 5;

/**
 * The period right before [from, to]: a whole calendar month is compared with the whole previous month, anything
 * else with the same number of days. It always ends the day before `from`.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const end = addDays(from, -1);
  const wholeMonth = from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) && addDays(to, 1).endsWith("-01");
  return { from: wholeMonth ? `${end.slice(0, 7)}-01` : addDays(from, -(diffDays(from, to) + 1)), to: end };
}

const isCancelled = (s: BookingStatus) => s === "cancelled_client" || s === "cancelled_salon";
/** Took place, is planned or waits for approval / payment: its money counts. */
const isExpected = (b: StatsBookingInput, now: number) => b.status === "completed" || occupiesTime(b.status, b.holdUntil, now);
const isVisit = (b: StatsBookingInput, now: number) => b.status === "no_show" || isExpected(b, now);

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

export function figures(bookings: readonly StatsBookingInput[], ratings: readonly number[], now: number): StatsFigures {
  let visits = 0;
  let cancelled = 0;
  let over = 0;
  let noShows = 0;
  let paidMinor = 0;
  let dueMinor = 0;
  let expectedCount = 0;
  let expectedSum = 0;
  for (const b of bookings) {
    paidMinor += b.paidMinor; // a deposit kept after a late cancellation is income too
    if (isCancelled(b.status)) cancelled++;
    if (!isVisit(b, now)) continue;
    visits++;
    if (b.status === "no_show" || b.status === "completed" || (b.status === "confirmed" && b.endAt <= now)) over++;
    if (b.status === "no_show") {
      noShows++;
      continue;
    }
    expectedCount++;
    expectedSum += b.totalMinor;
    dueMinor += Math.max(0, b.totalMinor - b.paidMinor);
  }
  return {
    bookings: visits,
    revenueMinor: paidMinor + dueMinor,
    paidMinor,
    avgCheckMinor: expectedCount > 0 ? Math.round(expectedSum / expectedCount / 100) * 100 : null,
    cancelPct: pct(cancelled, visits + cancelled),
    noShowPct: pct(noShows, over),
    rating: ratings.length > 0 ? Math.round((ratings.reduce((a, r) => a + r, 0) / ratings.length) * 10) / 10 : null,
  };
}

/** Visits per local day. The day is guessed from the time passed since the first one, then checked against its borders. */
export function dailyCounts(bookings: readonly StatsBookingInput[], from: string, to: string, tz: string, now: number): { date: string; count: number }[] {
  const days = localDays(from, to, tz);
  const counts = days.map(({ date }) => ({ date, count: 0 }));
  const start = days[0]?.from ?? Infinity;
  for (const b of bookings) {
    if (b.startAt < start || !isVisit(b, now)) continue;
    // An hour less: days are 23 or 25 hours long when the clock changes, so the guess is never too late.
    let i = Math.max(0, Math.floor((b.startAt - start) / (DAY_MINUTES * MINUTE_MS) - 1 / 23));
    while (i < days.length && b.startAt >= (days[i]?.to ?? Infinity)) i++;
    const day = counts[i];
    if (day) day.count++;
  }
  return counts;
}

/** Most booked services: how many visits had each one and its share of all visits. */
export function topServices(bookings: readonly StatsBookingInput[], now: number): { id: string; name: Localized; count: number; pct: number }[] {
  const byId = new Map<string, { id: string; name: Localized; count: number }>();
  let visits = 0;
  for (const b of bookings) {
    if (!isVisit(b, now)) continue;
    visits++;
    for (const s of b.services) {
      const row = byId.get(s.id) ?? { id: s.id, name: s.name, count: 0 };
      row.count++;
      byId.set(s.id, row);
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.count - a.count || byIdOrder(a, b))
    .slice(0, TOP_SERVICES)
    .map((s) => ({ ...s, pct: pct(s.count, visits) ?? 0 }));
}

export interface WorkInput {
  hours: readonly DayRangeInput[];
  breaks: readonly DayRangeInput[];
  timeOff: readonly { masterId: string; startAt: number; endAt: number }[];
}

type Span = [number, number];

/** Working minutes of a master over the period. */
export function workMinutes(masterId: string, from: string, to: string, tz: string, w: WorkInput): number {
  const mine = (r: DayRangeInput) => r.masterId === masterId;
  const week: Span[][] = Array.from({ length: 7 }, (_, wd) =>
    subtractRanges(
      w.hours.filter((h) => mine(h) && h.weekday === wd).map((h): Span => [h.startMin, h.endMin]),
      w.breaks.filter((b) => mine(b) && b.weekday === wd).map((b): Span => [b.startMin, b.endMin]),
    ),
  );
  const off = w.timeOff.filter((o) => o.masterId === masterId);
  let total = 0;
  for (const { date: d, weekday } of localDays(from, to, tz)) {
    const spans = week[weekday] ?? [];
    if (off.length === 0) {
      total += spans.reduce((sum, [a, b]) => sum + b - a, 0);
      continue;
    }
    const utc = spans.map(([a, b]): Span => [localToUtc(d, a, tz), localToUtc(d, b, tz)]);
    const open = subtractRanges(utc, off.map((o): Span => [o.startAt, o.endAt]));
    total += open.reduce((sum, [a, b]) => sum + b - a, 0) / MINUTE_MS;
  }
  return total;
}

/** Share of the working time that is booked, 0–100. Booked without any working time = 100. */
export function loadPct(bookings: readonly StatsBookingInput[], masterId: string, workMin: number, now: number): number {
  let booked = 0;
  for (const b of bookings) if (b.masterId === masterId && isVisit(b, now)) booked += (b.endAt - b.startAt) / MINUTE_MS;
  if (workMin <= 0) return booked > 0 ? 100 : 0;
  return Math.min(100, Math.round((booked / workMin) * 100));
}
