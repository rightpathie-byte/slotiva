// A visit to several masters (decision 113): when no one master does everything, find ready-made timetables.
// Pure: gets the masters' free time per day (freeDay), tries every order of the services and keeps the timetable with
// the least waiting between masters, the soonest day first. Cheap on purpose: an earliest-fit chain per start time.
import type { FreeDay, Span } from "./slots";
import { MINUTE_MS } from "./time";

export interface PlanUnit {
  /** Service id, or booking id when an existing visit is moved. */
  key: string;
  durationMin: number;
  /** Masters who can do it, best first. */
  masterIds: readonly string[];
}

export interface PlanDay {
  date: string;
  /** Days from today: a later day costs as much as DAY_COST_MIN of waiting. */
  offset: number;
  weekend: boolean;
  day: FreeDay;
}

export interface PlanPart {
  keys: string[];
  masterId: string;
  startAt: number;
  endAt: number;
}

export const PLAN_KINDS = ["one_day", "weekend", "afternoon", "morning", "two_days", "other_day"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export interface Plan {
  kind: PlanKind;
  parts: PlanPart[];
  /** Waiting between masters on the same day, minutes. */
  waitMin: number;
}

export interface PlanOptions {
  /** Two services in a row by one master become one booking. Off when existing bookings are moved: each stays itself. */
  merge: boolean;
  bufferMin: number;
  /** A visit being moved: when it starts now. Offering that again would move nothing. */
  notAt?: number;
}

/** Longer waiting in all is not «one visit» any more. */
export const MAX_WAIT_MIN = 90;
/** Coming a day later is worth this much less waiting. */
const DAY_COST_MIN = 30;
/** With a one-day plan further away than this, two visits sooner are offered as well… */
const FAR_DAYS = 5;
/** …and they come first when they save this many days. */
const MUCH_SOONER_DAYS = 7;
const NOON_MIN = 12 * 60;
const LUNCH_END_MIN = 13 * 60;
export const MAX_PLANS = 3;

interface Chain {
  parts: PlanPart[];
  waitMin: number;
  startMinute: number;
}

const sum = (list: readonly PlanUnit[]) => list.reduce((n, u) => n + u.durationMin, 0);

/** All orders of the units (≤ 3 → ≤ 6). */
export function permutations<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [[...list]];
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** The earliest grid start ≥ `from` where [t, t + length) lies inside free time; null = not before `until`. */
function earliest(spans: readonly Span[], from: number, length: number, until: number, grid: (t: number) => number): number | null {
  for (const [s, e] of spans) {
    if (e - length < from) continue;
    const t = grid(Math.max(s, from));
    if (t > until) return null;
    if (t + length <= e) return t;
  }
  return null;
}

const inside = (spans: readonly Span[], from: number, to: number) => spans.some(([s, e]) => from >= s && to <= e);

/** One order of services from one start, each next one as early as possible. null = does not fit or too much waiting. */
function chainFrom(order: readonly PlanUnit[], startAt: number, day: FreeDay, opts: PlanOptions): PlanPart[] | null {
  const parts: PlanPart[] = [];
  const busyUntil = new Map<string, number>();
  let at = startAt;
  let waitLeft = MAX_WAIT_MIN * MINUTE_MS;
  for (let i = 0; i < order.length; i++) {
    const u = order[i] as PlanUnit;
    const next = order[i + 1];
    const length = u.durationMin * MINUTE_MS;
    const prev = parts[parts.length - 1];
    let best: { masterId: string; startAt: number; score: number } | null = null;
    for (let m = 0; m < u.masterIds.length; m++) {
      const id = u.masterIds[m] as string;
      const spans = day.free.get(id) ?? [];
      let t: number | null;
      if (!prev) t = inside(spans, at, at + length) ? at : null;
      else if (id === prev.masterId && inside(spans, at, at + length)) t = at; // goes on without a break
      else {
        const rest = busyUntil.get(id);
        const from = rest === undefined ? at : Math.max(at, rest + opts.bufferMin * MINUTE_MS);
        t = earliest(spans, from, length, at + waitLeft, day.grid);
      }
      if (t === null) continue;
      // The earliest wins; of equal ones — the master who also does the next service, then the one listed first.
      const score = (id === prev?.masterId ? 0 : 2) + (next?.masterIds.includes(id) ? 0 : 1);
      if (!best || t < best.startAt || (t === best.startAt && score < best.score)) best = { masterId: id, startAt: t, score };
    }
    if (!best) return null;
    waitLeft -= best.startAt - at;
    const endAt = best.startAt + length;
    if (opts.merge && prev && prev.masterId === best.masterId && prev.endAt === best.startAt) {
      prev.keys.push(u.key);
      prev.endAt = endAt;
    } else parts.push({ keys: [u.key], masterId: best.masterId, startAt: best.startAt, endAt });
    busyUntil.set(best.masterId, endAt);
    at = endAt;
  }
  return parts;
}

/** The best timetable of the day among those whose start passes `fits`: least waiting, fewest masters, earliest. */
function bestOfDay(orders: readonly PlanUnit[][], d: PlanDay, opts: PlanOptions, stepMin: number, fits: (minute: number) => boolean = () => true): Chain | null {
  let best: Chain | null = null;
  const length = sum(orders[0] ?? []) * MINUTE_MS;
  for (const order of orders) {
    const first = order[0];
    if (!first) continue;
    const tried = new Set<number>();
    for (const id of first.masterIds) {
      for (const [s, e] of d.day.free.get(id) ?? []) {
        for (let t = d.day.grid(s); t + first.durationMin * MINUTE_MS <= e; t += stepMin * MINUTE_MS) {
          if (tried.has(t)) continue;
          tried.add(t);
          if (t === opts.notAt) continue;
          const startMinute = d.day.localMinute(t);
          if (!fits(startMinute)) continue;
          // Nothing left to improve: this start cannot beat a timetable without waiting that begins earlier.
          if (best && best.waitMin === 0 && best.parts.length === 1 && t >= (best.parts[0]?.startAt ?? 0)) continue;
          const parts = chainFrom(order, t, d.day, opts);
          const end = parts?.[parts.length - 1]?.endAt;
          if (!parts || end === undefined) continue;
          const waitMin = Math.round((end - t - length) / MINUTE_MS);
          const begins = best?.parts[0]?.startAt ?? Infinity;
          if (!best || waitMin < best.waitMin || (waitMin === best.waitMin && (parts.length < best.parts.length || (parts.length === best.parts.length && t < begins)))) {
            best = { parts, waitMin, startMinute };
          }
        }
      }
    }
  }
  return best;
}

type Pick = { chain: Chain; day: PlanDay };
const costOf = (p: Pick) => p.chain.waitMin + p.day.offset * DAY_COST_MIN;

/** The cheapest day: a day is skipped once even without waiting it could not win. */
function bestDay(orders: readonly PlanUnit[][], days: readonly PlanDay[], opts: PlanOptions, stepMin: number, fits?: (minute: number) => boolean): Pick | null {
  let best: Pick | null = null;
  for (const day of days) {
    if (best && costOf(best) <= day.offset * DAY_COST_MIN) break;
    const chain = bestOfDay(orders, day, opts, stepMin, fits);
    if (chain && (!best || costOf({ chain, day }) < costOf(best))) best = { chain, day };
  }
  return best;
}

/** Two visits on different days (or, if it must be, one day per service), as soon as possible. */
function twoDays(units: readonly PlanUnit[], days: readonly PlanDay[], opts: PlanOptions, stepMin: number): Pick[] | null {
  const halves =
    units.length === 2 ? [[[units[0]], [units[1]]]] : units.map((u) => [units.filter((x) => x !== u), [u]]);
  let best: Pick[] | null = null;
  const last = (p: readonly Pick[]) => Math.max(...p.map((x) => x.day.offset));
  const total = (p: readonly Pick[]) => last(p) * DAY_COST_MIN + p.reduce((n, x) => n + x.chain.waitMin + x.day.offset, 0);
  const tryParts = (parts: PlanUnit[][]) => {
    const orders = parts.map((p) => permutations(p));
    // Either half may come first; the other one takes the nearest of the remaining days.
    for (const turn of permutations(parts.map((_, i) => i))) {
      const picked: Pick[] = [];
      for (const i of turn) {
        const left = days.filter((d) => !picked.some((p) => p.day.date === d.date));
        const p = bestDay(orders[i] ?? [], left, opts, stepMin);
        if (!p) break;
        picked.push(p);
      }
      if (picked.length === parts.length && (!best || total(picked) < total(best))) best = picked;
    }
  };
  for (const h of halves) tryParts(h as PlanUnit[][]);
  if (!best && units.length > 2) tryParts(units.map((u) => [u]));
  return best;
}

/**
 * Up to three timetables, the best one first: everything in one day soonest and with the least waiting, then another
 * half of the day and a weekend. If no day has room for all of it (or only a far one), two visits are offered.
 */
export function planVisits(units: readonly PlanUnit[], days: readonly PlanDay[], opts: PlanOptions & { stepMin: number }): Plan[] {
  const orders = permutations(units);
  const { stepMin } = opts;
  const out: Plan[] = [];
  const seen = new Set<string>();
  const add = (kind: PlanKind, picks: readonly Pick[]) => {
    const parts = picks.flatMap((p) => p.chain.parts).sort((a, b) => a.startAt - b.startAt);
    const id = parts.map((p) => `${p.masterId}${p.startAt}`).join();
    if (seen.has(id) || out.length >= MAX_PLANS) return;
    seen.add(id);
    out.push({ kind, parts, waitMin: picks.reduce((n, p) => n + p.chain.waitMin, 0) });
  };

  const best = bestDay(orders, days, opts, stepMin);
  const split = !best || best.day.offset > FAR_DAYS ? twoDays(units, days, opts, stepMin) : null;
  const saved = split ? (best?.day.offset ?? Infinity) - Math.max(...split.map((p) => p.day.offset)) : 0;
  if (split && saved >= MUCH_SOONER_DAYS) add("two_days", split);
  if (best) add("one_day", [best]);
  if (split && saved > 0) add("two_days", split);
  if (!best) return out;

  const late = best.chain.startMinute >= LUNCH_END_MIN;
  const other = bestDay(orders, days, opts, stepMin, late ? (m) => m < NOON_MIN : (m) => m >= LUNCH_END_MIN);
  const weekend = best.day.weekend
    ? null
    : bestDay(
        orders,
        days.filter((d) => d.weekend),
        opts,
        stepMin,
      );
  if (other) add(late ? "morning" : "afternoon", [other]);
  if (weekend) add("weekend", [weekend]);
  // Busy masters: there is always a choice of at least two days, if there are two.
  if (out.length < 2) {
    const second = bestDay(
      orders,
      days.filter((d) => d.date !== best.day.date),
      opts,
      stepMin,
    );
    if (second) add("other_day", [second]);
  }
  return out;
}
