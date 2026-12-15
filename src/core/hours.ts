// Weekly working hours (A-07): is the week valid, and which future bookings would a change leave outside it (E20).
// Pure functions.
import { subtractRanges } from "./slots";
import { localDate, localToUtc, weekday } from "./time";

export interface WeekRange {
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface Week {
  hours: readonly WeekRange[];
  breaks: readonly WeekRange[];
}

const overlaps = (list: readonly WeekRange[]) => list.some((a, i) => list.some((b, j) => i < j && a.weekday === b.weekday && a.startMin < b.endMin && b.startMin < a.endMin));

/** Ranges are not empty and do not overlap; every break lies inside working time of its day. */
export function weekIssue(week: Week): "hours" | "breaks" | null {
  const empty = (r: WeekRange) => r.endMin <= r.startMin;
  if (week.hours.some(empty) || overlaps(week.hours)) return "hours";
  if (week.breaks.some(empty) || overlaps(week.breaks)) return "breaks";
  const inside = week.breaks.every((b) => week.hours.some((h) => h.weekday === b.weekday && h.startMin <= b.startMin && b.endMin <= h.endMin));
  return inside ? null : "breaks";
}

/** Does [startAt, endAt) fit the weekly working time (without time off)? */
export function fitsWeek(b: { startAt: number; endAt: number }, week: Week, tz: string): boolean {
  const date = localDate(b.startAt, tz);
  const wd = weekday(date);
  const day = (list: readonly WeekRange[]) => list.filter((r) => r.weekday === wd).map((r): [number, number] => [r.startMin, r.endMin]);
  return subtractRanges(day(week.hours), day(week.breaks)).some(([s, e]) => b.startAt >= localToUtc(date, s, tz) && b.endAt <= localToUtc(date, e, tz));
}

/** E20: bookings that fit the old week but not the new one. One already outside the old week does not block a change. */
export function outsideNewWeek<T extends { startAt: number; endAt: number }>(bookings: readonly T[], before: Week, after: Week, tz: string): T[] {
  return bookings.filter((b) => !fitsWeek(b, after, tz) && fitsWeek(b, before, tz));
}
