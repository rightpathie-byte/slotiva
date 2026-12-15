// Pure logic of the catalog screens: price input, the weekly hours form, new order after a drag.
import type { AdminHoursDto, WeekRangeDto } from "../../../shared/types";
import { hm, minutesToHm } from "../../../src/core/time";

/** «1 100,50» → 110050 kopiyky; null = not a price. */
export function parsePrice(input: string): number | null {
  const s = input.replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** 110050 → «1100.50», 45000 → «450» — the text to edit. */
export function priceInput(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}

export interface SpanInput {
  from: string;
  to: string;
}

/** One weekday of the form; times are "HH:MM" as in <input type="time">. */
export interface DayInput extends SpanInput {
  on: boolean;
  breaks: SpanInput[];
}

const DEFAULT_DAY: SpanInput = { from: "10:00", to: "19:00" };

/** Several working ranges of a day become one range with breaks between them, so nothing is lost. */
export function weekToForm(week: Pick<AdminHoursDto, "hours" | "breaks">): DayInput[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const ranges = week.hours.filter((h) => h.weekday === weekday).sort((a, b) => a.startMin - b.startMin);
    const first = ranges[0];
    const last = ranges.at(-1);
    if (!first || !last) return { on: false, ...DEFAULT_DAY, breaks: [] };
    const gaps = ranges.slice(1).map((r, i) => ({ startMin: ranges[i]!.endMin, endMin: r.startMin }));
    const breaks = [...week.breaks.filter((b) => b.weekday === weekday), ...gaps.filter((g) => g.endMin > g.startMin)].sort((a, b) => a.startMin - b.startMin);
    return { on: true, from: minutesToHm(first.startMin), to: minutesToHm(last.endMin), breaks: breaks.map((b) => ({ from: minutesToHm(b.startMin), to: minutesToHm(b.endMin) })) };
  });
}

/** null = something is not filled in or wrong (the same rules as the server's weekIssue). */
export function formToWeek(days: readonly DayInput[]): { hours: WeekRangeDto[]; breaks: WeekRangeDto[] } | null {
  const hours: WeekRangeDto[] = [];
  const breaks: WeekRangeDto[] = [];
  for (const [weekday, d] of days.entries()) {
    if (!d.on) continue;
    if (!d.from || !d.to) return null;
    const day = { weekday, startMin: hm(d.from), endMin: hm(d.to) };
    if (day.endMin <= day.startMin) return null;
    hours.push(day);
    let edge = day.startMin;
    for (const b of [...d.breaks].sort((x, y) => x.from.localeCompare(y.from))) {
      if (!b.from || !b.to) return null;
      const r = { weekday, startMin: hm(b.from), endMin: hm(b.to) };
      if (r.endMin <= r.startMin || r.startMin < edge || r.endMin > day.endMin) return null;
      edge = r.endMin;
      breaks.push(r);
    }
  }
  return { hours, breaks };
}

/** A day switched on takes the hours and breaks of the nearest working day before it (or after), else 10:00–19:00. */
export function switchDay(days: readonly DayInput[], weekday: number, on: boolean): DayInput[] {
  const near = days.slice(0, weekday).reverse().find((d) => d.on) ?? days.slice(weekday + 1).find((d) => d.on);
  return days.map((d, i) => (i !== weekday ? d : on && near ? { ...near, breaks: near.breaks.map((b) => ({ ...b })) } : { ...d, on }));
}

/** All ids in their new order after one group (a category's services) was rearranged. */
export function mergeOrder(all: readonly string[], group: readonly string[]): string[] {
  const inGroup = new Set(group);
  let i = 0;
  return all.map((id) => (inGroup.has(id) ? group[i++]! : id));
}
