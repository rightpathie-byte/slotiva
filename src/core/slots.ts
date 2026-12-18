// Free slots for one local day — docs/06-architecture.md §9.2, step by step. Pure function, no I/O.
import { TIME_HOLDING_STATUSES, type BookingStatus } from "../../shared/constants";
import { addDays, diffDays, localDate, localToUtc, MINUTE_MS, utcToLocal } from "./time";

export interface MinuteRange {
  startMin: number;
  endMin: number;
}

export interface TimeRange {
  startAt: number;
  endAt: number;
}

export interface SlotRules {
  stepMin: number;
  bufferMin: number;
  minLeadMin: number;
  horizonDays: number;
}

export interface SlotMaster {
  id: string;
  /** Working intervals of this weekday, minutes from local midnight (several per day allowed). */
  hours: MinuteRange[];
  breaks: MinuteRange[];
  /** UTC. */
  timeOff: TimeRange[];
  /** Bookings that hold time (see occupiesTime) + demo synthetics. UTC, WITHOUT buffer. */
  busy: TimeRange[];
  /** For "any master": fewer bookings today goes first. */
  bookingsToday: number;
  sort: number;
}

export interface SlotInput {
  /** Local salon date "YYYY-MM-DD". */
  date: string;
  tz: string;
  now: number;
  /** Sum of the chosen services' durations. */
  durationMin: number;
  rules: SlotRules;
  masters: SlotMaster[];
}

export interface Slot {
  startAt: number;
  masterIds: string[];
}

export type Span = [number, number];

/** `ranges` minus `cuts`; both lists of [start, end). Result sorted, empty pieces dropped. */
export function subtractRanges(ranges: readonly Span[], cuts: readonly Span[]): Span[] {
  let out: Span[] = ranges.filter(([s, e]) => e > s).map(([s, e]) => [s, e]);
  for (const [cs, ce] of cuts) {
    if (ce <= cs) continue;
    const next: Span[] = [];
    for (const [s, e] of out) {
      if (ce <= s || cs >= e) {
        next.push([s, e]);
        continue;
      }
      if (cs > s) next.push([s, cs]);
      if (ce < e) next.push([ce, e]);
    }
    out = next;
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Does a booking with this status hold the master's time at `now`? (§9.1; SL-10) */
export function occupiesTime(status: BookingStatus, holdUntil: number | null, now: number): boolean {
  if (!(TIME_HOLDING_STATUSES as readonly string[]).includes(status)) return false;
  if (status === "pending_payment") return holdUntil !== null && holdUntil > now;
  return true;
}

/** Bookings → busy ranges for computeSlots (only those that hold time). */
export function busyFromBookings(
  rows: readonly { startAt: number; endAt: number; status: BookingStatus; holdUntil: number | null }[],
  now: number,
): TimeRange[] {
  return rows.filter((b) => occupiesTime(b.status, b.holdUntil, now)).map((b) => ({ startAt: b.startAt, endAt: b.endAt }));
}

interface DayFrame {
  /** 24 h; false on the two days a year when the clock changes. */
  regularDay: boolean;
  localMinute(t: number): number;
  toUtc(minute: number): number;
}

function dayFrame(date: string, tz: string): DayFrame {
  const dayStart = localToUtc(date, 0, tz);
  const dayEnd = localToUtc(addDays(date, 1), 0, tz);
  // An ordinary day is exactly 24 h: local minute = minutes since local midnight. DST days (23/25 h) ask the zone.
  const regularDay = dayEnd - dayStart === 24 * 60 * MINUTE_MS;
  const localMinute = (t: number): number => (regularDay ? Math.floor((t - dayStart) / MINUTE_MS) : utcToLocal(t, tz).minute);
  const toUtc = (minute: number): number => (regularDay ? dayStart + minute * MINUTE_MS : localToUtc(date, minute, tz));
  return { regularDay, localMinute, toUtc };
}

/** When the master works on this day: hours − breaks − time off, UTC (DST-safe, E15). */
function workSpans(master: Pick<SlotMaster, "hours" | "breaks" | "timeOff">, f: DayFrame): Span[] {
  const local = subtractRanges(
    master.hours.map((h) => [h.startMin, h.endMin]),
    master.breaks.map((b) => [b.startMin, b.endMin]),
  );
  return subtractRanges(
    local.map(([s, e]) => [f.toUtc(s), f.toUtc(e)]),
    master.timeOff.map((o) => [o.startAt, o.endAt]),
  );
}

/** First moment ≥ `from` on the local grid (xx:00, xx:15…). */
function toGrid(from: number, stepMin: number, f: DayFrame): number {
  const t = Math.ceil(from / MINUTE_MS) * MINUTE_MS;
  const rem = f.localMinute(t) % stepMin;
  return rem === 0 ? t : t + (stepMin - rem) * MINUTE_MS;
}

export interface FreeDay {
  /** Master id → free time: a visit fits if it lies inside one of the spans (breaks between bookings are cut off). */
  free: Map<string, Span[]>;
  /** The same without any bookings: working time only. */
  work: Map<string, Span[]>;
  grid(from: number): number;
  localMinute(t: number): number;
}

/** Free time of several masters on one day — for planning a visit to several of them. Empty outside the bookable days. */
export function freeDay(input: Omit<SlotInput, "durationMin">): FreeDay {
  const { date, tz, now, rules } = input;
  const f = dayFrame(date, tz);
  const ahead = diffDays(localDate(now, tz), date);
  const open = ahead >= 0 && ahead <= rules.horizonDays;
  const earliest = now + rules.minLeadMin * MINUTE_MS;
  const bufferMs = rules.bufferMin * MINUTE_MS;
  const free = new Map<string, Span[]>();
  const work = new Map<string, Span[]>();
  for (const m of input.masters) {
    const spans = open ? subtractRanges(workSpans(m, f), [[0, earliest]]) : [];
    work.set(m.id, spans);
    free.set(
      m.id,
      subtractRanges(
        spans,
        m.busy.map((b) => [b.startAt - bufferMs, b.endAt + bufferMs]),
      ),
    );
  }
  return { free, work, grid: (from) => toGrid(from, rules.stepMin, f), localMinute: f.localMinute };
}

export function computeSlots(input: SlotInput): Slot[] {
  const { date, tz, now, rules } = input;

  // 1. Bounds: not in the past, not past the horizon.
  const ahead = diffDays(localDate(now, tz), date);
  if (ahead < 0 || ahead > rules.horizonDays) return [];

  const frame = dayFrame(date, tz);
  const { regularDay, localMinute } = frame;

  const durationMs = input.durationMin * MINUTE_MS;
  const bufferMs = rules.bufferMin * MINUTE_MS;
  const stepMs = rules.stepMin * MINUTE_MS;
  const earliest = now + rules.minLeadMin * MINUTE_MS;

  const byStart = new Map<number, string[]>();

  for (const master of input.masters) {
    // 2.1–2.3 Working intervals of the day = hours − breaks − time off, in UTC.
    const work = workSpans(master, frame);
    // 2.4 Each booking takes [startAt, endAt + buffer).
    const busy: Span[] = master.busy.map((b) => [b.startAt, b.endAt + bufferMs]);

    for (const [ws, we] of work) {
      // 2.5 First candidate: not before the interval or `earliest`, rounded up to the local grid (xx:00, xx:15…).
      let t = toGrid(Math.max(ws, earliest), rules.stepMin, frame);

      // 2.6 [t, t + D) inside the interval; [t, t + D + buffer) free of every busy range; t ≥ earliest (by construction).
      for (; t + durationMs <= we; t += stepMs) {
        const end = t + durationMs + bufferMs;
        let free = true;
        for (const [bs, be] of busy) {
          if (t < be && end > bs) {
            free = false;
            break;
          }
        }
        if (!free) continue;
        const ids = byStart.get(t);
        if (ids) ids.push(master.id);
        else byStart.set(t, [master.id]);
      }
    }
  }

  // 3. Merge, sorted by time.
  const starts = [...byStart.keys()].sort((a, b) => a - b);
  const out: Slot[] = [];
  const seenLocal = new Set<number>();
  for (const startAt of starts) {
    if (!regularDay) {
      // Autumn DST: 03:00–03:59 happens twice; show each wall time once (the first).
      const minute = localMinute(startAt);
      if (seenLocal.has(minute)) continue;
      seenLocal.add(minute);
    }
    out.push({ startAt, masterIds: byStart.get(startAt) ?? [] });
  }
  return out;
}

/**
 * "Any free master": the order in which to try the masters for one slot (§9.2) —
 * fewer bookings today first, then the salon's sort order.
 */
export function orderMastersForAny(masterIds: readonly string[], masters: readonly Pick<SlotMaster, "id" | "bookingsToday" | "sort">[]): string[] {
  const info = new Map(masters.map((m) => [m.id, m]));
  return [...masterIds].sort((a, b) => {
    const ma = info.get(a);
    const mb = info.get(b);
    const byLoad = (ma?.bookingsToday ?? 0) - (mb?.bookingsToday ?? 0);
    return byLoad !== 0 ? byLoad : (ma?.sort ?? 0) - (mb?.sort ?? 0);
  });
}

/** A busy booking the admin's chosen time may run into; `ref` is passed back (booking id). */
export interface BusyRef extends TimeRange {
  ref: string;
}

export type AdminTimeIssue = { code: "OUT_OF_HOURS" } | { code: "OVERLAP"; ref: string };

/**
 * The admin places a booking by hand (A-03) or moves one: no step grid, lead time, horizon or client limits,
 * but [startAt, endAt) must lie inside the master's working time of that local day (hours − breaks − time off)
 * and keep the buffer from every other busy booking. null = fine. Pure; DST-safe through localToUtc.
 */
export function adminTimeIssue(input: {
  date: string;
  tz: string;
  startAt: number;
  endAt: number;
  hours: readonly MinuteRange[];
  breaks: readonly MinuteRange[];
  timeOff: readonly TimeRange[];
  busy: readonly BusyRef[];
  bufferMin: number;
}): AdminTimeIssue | null {
  const local = subtractRanges(
    input.hours.map((h) => [h.startMin, h.endMin]),
    input.breaks.map((b) => [b.startMin, b.endMin]),
  );
  const work = subtractRanges(
    local.map(([s, e]) => [localToUtc(input.date, s, input.tz), localToUtc(input.date, e, input.tz)]),
    input.timeOff.map((o) => [o.startAt, o.endAt]),
  );
  if (!work.some(([s, e]) => input.startAt >= s && input.endAt <= e)) return { code: "OUT_OF_HOURS" };
  const bufferMs = input.bufferMin * MINUTE_MS;
  const hit = [...input.busy]
    .sort((a, b) => a.startAt - b.startAt)
    .find((b) => b.startAt < input.endAt + bufferMs && b.endAt + bufferMs > input.startAt);
  return hit ? { code: "OVERLAP", ref: hit.ref } : null;
}
