// Three suggested times (docs/05-design.md §6, QuickSlots): the earliest one, one after lunch and one at the weekend
// (or next week). Pure: the days and their slots come from the API, unit tests are in tests/tips.test.ts.
import type { AvailabilityDayDto, DaySlotsDto, SlotDto } from "../../../shared/types";
import { addDays, utcToLocal, weekday } from "../../../src/core/time";

export type TipKind = "early" | "afternoon" | "weekend" | "next_week";
export interface Tip {
  kind: TipKind;
  slot: SlotDto;
}

const LUNCH_END = 13 * 60;
const NOON = 12 * 60;

export interface TipDays {
  /** First day with free time. */
  first: string | null;
  /** The next one: used when the first day has no afternoon left. */
  second: string | null;
  weekend: { date: string; kind: "weekend" | "next_week" } | null;
}

/** Which days' slots are needed. */
export function tipDays(days: readonly AvailabilityDayDto[]): TipDays {
  const free = days.filter((d) => d.free > 0).map((d) => d.date);
  const first = free[0] ?? null;
  if (!first) return { first, second: null, weekend: null };
  const later = free.slice(1);
  const weekend = later.find((d) => weekday(d) >= 5);
  // Nobody works at the weekend: a day of the next calendar week, counted from today (the first day asked for).
  const today = days[0]?.date ?? first;
  const monday = addDays(today, 7 - weekday(today));
  const nextWeek = later.filter((d) => d >= monday && d < addDays(monday, 7));
  // The second free day may already give the afternoon tip: another day is more of a choice.
  const next = nextWeek.find((d) => d !== later[0]) ?? nextWeek[0];
  return {
    first,
    second: later[0] ?? null,
    weekend: weekend ? { date: weekend, kind: "weekend" } : next ? { date: next, kind: "next_week" } : null,
  };
}

const all = (d: DaySlotsDto | undefined): SlotDto[] => (d ? [...d.morning, ...d.afternoon, ...d.evening] : []);

export function pickTips(want: TipDays, slots: { first?: DaySlotsDto; second?: DaySlotsDto; weekend?: DaySlotsDto }, tz: string): Tip[] {
  const minute = (s: SlotDto) => utcToLocal(s.startAt, tz).minute;
  const early = all(slots.first)[0];
  if (!early) return [];
  const out: Tip[] = [{ kind: "early", slot: early }];
  const used = (s: SlotDto) => out.some((t) => t.slot.startAt === s.startAt);

  const afterLunch = (d: DaySlotsDto | undefined) => all(d).find((s) => minute(s) >= LUNCH_END);
  // When the day itself starts after lunch, its first slot is already the earliest tip.
  const afternoon = minute(early) < LUNCH_END ? (afterLunch(slots.first) ?? afterLunch(slots.second)) : afterLunch(slots.second);
  if (afternoon) out.push({ kind: "afternoon", slot: afternoon });

  if (want.weekend) {
    // The middle of the day suits most people on a day off; next week — simply the first free time.
    const list = all(slots.weekend).filter((s) => !used(s));
    const best = want.weekend.kind === "weekend" ? [...list].sort((a, b) => Math.abs(minute(a) - NOON) - Math.abs(minute(b) - NOON))[0] : list[0];
    if (best) out.push({ kind: want.weekend.kind, slot: best });
  }
  return out;
}
