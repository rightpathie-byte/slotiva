// The ONLY place that turns local salon time into UTC and back (CLAUDE.md).
// Moments: UTC unix ms. Dates: local "YYYY-MM-DD". Time of day: minutes from local midnight.
// The server's own time zone is never used: all arithmetic is done on UTC fields + the salon's offset.
import { tzOffset } from "@date-fns/tz";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MINUTES = 24 * 60;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(date: string): { y: number; m: number; d: number } {
  const match = DATE_RE.exec(date);
  if (!match) throw new Error(`Bad date: ${date}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 01:00 UTC on the last Sunday of a 31-day month (0-based): when EU clocks change. */
function lastSunday(year: number, month: number): number {
  return Date.UTC(year, month, 31 - new Date(Date.UTC(year, month, 31)).getUTCDay(), 1);
}

/** [start, end) of Kyiv summer time by year: asked for on every conversion. */
const kyivSummer = new Map<number, readonly [number, number]>();

function summerOf(year: number): readonly [number, number] {
  let s = kyivSummer.get(year);
  if (!s) kyivSummer.set(year, (s = [lastSunday(year, 2), lastSunday(year, 9)]));
  return s;
}

/**
 * UTC offset of `tz` at moment `ms`, in minutes (Kyiv winter = 120, summer = 180).
 * Kyiv goes by the EU rule instead of the time zone data, which takes over 10 ms of CPU to load in a fresh isolate
 * (decision 128). If Ukraine stops changing its clocks, change the rule here; SL-16 compares it with the data.
 */
export function offsetMin(ms: number, tz: string): number {
  if (tz === "Europe/Kyiv") {
    const year = new Date(ms).getUTCFullYear();
    if (year >= 2000 && year <= 2037) {
      const [start, end] = summerOf(year);
      return ms >= start && ms < end ? 180 : 120;
    }
  }
  return tzOffset(tz, new Date(ms));
}

/** "YYYY-MM-DD" + n days (calendar arithmetic, no time zone involved). */
export function addDays(date: string, n: number): string {
  const { y, m, d } = parseDate(date);
  return formatUtcDate(Date.UTC(y, m - 1, d + n));
}

/** Whole days from `a` to `b` (b − a). */
export function diffDays(a: string, b: string): number {
  const pa = parseDate(a);
  const pb = parseDate(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / (DAY_MINUTES * MINUTE_MS));
}

/** Day of week of a local date: 0 = Monday … 6 = Sunday. */
export function weekday(date: string): number {
  const { y, m, d } = parseDate(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/**
 * Local wall time (`date`, `minute` from midnight; 1440 = next midnight) → UTC ms.
 * DST: a wall time that does not exist (spring gap, 03:00–03:59 in Kyiv) maps to the moment one hour later on the
 * wall clock; a wall time that happens twice (autumn) maps to its LATER occurrence. Slot code never relies on
 * either: it steps through real UTC time (core/slots.ts).
 */
export function localToUtc(date: string, minute: number, tz: string): number {
  const { y, m, d } = parseDate(date);
  return wallToUtc(Date.UTC(y, m - 1, d, 0, minute), tz);
}

/** `guess` is the wall time written as if it were UTC. */
function wallToUtc(guess: number, tz: string): number {
  const first = offsetMin(guess, tz);
  let ms = guess - first * MINUTE_MS;
  const second = offsetMin(ms, tz);
  if (second !== first) ms = guess - second * MINUTE_MS;
  return ms;
}

export interface LocalTime {
  date: string;
  /** Minutes from local midnight. */
  minute: number;
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
}

/** UTC ms → local date, minute of day and weekday in `tz`. */
export function utcToLocal(ms: number, tz: string): LocalTime {
  const shifted = new Date(ms + offsetMin(ms, tz) * MINUTE_MS);
  const date = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  return {
    date,
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: (shifted.getUTCDay() + 6) % 7,
  };
}

/** Local date of moment `ms` in `tz`. */
export function localDate(ms: number, tz: string): string {
  return utcToLocal(ms, tz).date;
}

/** UTC bounds of a local day: [start of `date`, start of the next day). 23 or 25 hours on DST days. */
export function dayRangeUtc(date: string, tz: string): { from: number; to: number } {
  return { from: localToUtc(date, 0, tz), to: localToUtc(addDays(date, 1), 0, tz) };
}

export interface LocalDay {
  date: string;
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
  /** UTC ms: [start of the day, start of the next one). */
  from: number;
  to: number;
}

/** Every local day of [from, to], inclusive. Much cheaper than addDays + dayRangeUtc for each of them. */
export function localDays(from: string, to: string, tz: string): LocalDay[] {
  const { y, m, d } = parseDate(from);
  const out: LocalDay[] = [];
  let utc = Date.UTC(y, m - 1, d);
  let start = wallToUtc(utc, tz);
  for (let date = formatUtcDate(utc); date <= to; date = formatUtcDate(utc)) {
    const wd = (new Date(utc).getUTCDay() + 6) % 7;
    utc += DAY_MINUTES * MINUTE_MS;
    const end = wallToUtc(utc, tz);
    out.push({ date, weekday: wd, from: start, to: end });
    start = end;
  }
  return out;
}

/** "HH:MM" → minutes from midnight ("24:00" → 1440). */
export function hm(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Bad time: ${value}`);
  const total = Number(match[1]) * 60 + Number(match[2]);
  if (total > DAY_MINUTES || Number(match[2]) > 59) throw new Error(`Bad time: ${value}`);
  return total;
}

/** Minutes from midnight → "HH:MM". */
export function minutesToHm(minute: number): string {
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

/** Offsets a zone can have, minutes. Others: anything on Earth. */
const OFFSETS: Record<string, readonly [number, number]> = { "Europe/Kyiv": [120, 180] };

/**
 * Could the clock in `tz` show a time in [from, to) minutes now? false is certain, true is to be checked
 * exactly. Needs no time zone data, which takes over 10 ms of CPU to load in a fresh isolate.
 */
export function couldBe(now: number, tz: string, from: number, to: number): boolean {
  const [lo, hi] = OFFSETS[tz] ?? [-12 * 60, 14 * 60];
  if (hi - lo + (to - from) >= DAY_MINUTES) return true;
  const utc = Math.floor(now / MINUTE_MS) % DAY_MINUTES;
  // Local time is somewhere in [utc + lo, utc + hi]; does it meet [from, to) on this day or a neighbouring one?
  return [-DAY_MINUTES, 0, DAY_MINUTES].some((d) => utc + lo + d < to && utc + hi + d >= from);
}
