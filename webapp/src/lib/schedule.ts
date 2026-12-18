// Pure schedule math for the admin and master screens (A-02, A-03): what to show on a day, free windows, load,
// and which times the admin may pick. Working time and overlaps come from src/core/slots.ts — the same rules the
// server applies.
import { TIME_HOLDING_STATUSES } from "../../../shared/constants";
import type { AdminBookingDto, AdminScheduleDto, BookingStatus } from "../../../shared/types";
import { adminTimeIssue, subtractRanges } from "../../../src/core/slots";
import { addDays, DAY_MINUTES, localToUtc, MINUTE_MS, utcToLocal, weekday } from "../../../src/core/time";

type Span = [number, number];

const HIDDEN: readonly BookingStatus[] = ["cancelled_client", "cancelled_salon", "expired"];
export const holdsTime = (b: { status: BookingStatus }) => (TIME_HOLDING_STATUSES as readonly string[]).includes(b.status);

/** Windows shorter than this are not worth a row on the agenda. */
export const MIN_WINDOW_MIN = 30;
/** The admin's time scale (S-ADM-SCHEDULE). */
export const ADMIN_STEP_MIN = 15;

/** Monday of the week of a local date. */
export const weekStart = (date: string) => addDays(date, -weekday(date));

/** The day's visits (cancelled ones are not shown), optionally of one master. */
export function dayBookings(list: readonly AdminBookingDto[], date: string, tz: string, masterId: string | null = null): AdminBookingDto[] {
  return list
    .filter((b) => !HIDDEN.includes(b.status) && (!masterId || b.masterId === masterId) && utcToLocal(b.startAt, tz).date === date)
    .sort((a, b) => a.startAt - b.startAt);
}

/** Working time of a master on a date, UTC: hours − breaks − time off. */
export function workSpans(s: AdminScheduleDto, masterId: string, date: string, tz: string): Span[] {
  const wd = weekday(date);
  const mine = (r: { masterId: string; weekday: number }) => r.masterId === masterId && r.weekday === wd;
  const local = subtractRanges(
    s.hours.filter(mine).map((h): Span => [h.startMin, h.endMin]),
    s.breaks.filter(mine).map((b): Span => [b.startMin, b.endMin]),
  );
  return subtractRanges(
    local.map(([a, b]): Span => [localToUtc(date, a, tz), localToUtc(date, b, tz)]),
    s.timeOff.filter((o) => o.masterId === masterId).map((o): Span => [o.startAt, o.endAt]),
  );
}

export interface FreeWindow {
  masterId: string;
  startAt: number;
  endAt: number;
}

/** Time still free from `now` on, rounded up to the 15-minute scale. */
export function freeWindows(s: AdminScheduleDto, masterId: string, date: string, tz: string, now: number): FreeWindow[] {
  const busy = dayBookings(s.bookings, date, tz, masterId).map((b): Span => [b.startAt, b.endAt + s.bufferMin * MINUTE_MS]);
  const step = ADMIN_STEP_MIN * MINUTE_MS;
  return subtractRanges(workSpans(s, masterId, date, tz), busy)
    .map(([a, b]): Span => [Math.ceil(Math.max(a, now) / step) * step, b])
    .filter(([a, b]) => b - a >= MIN_WINDOW_MIN * MINUTE_MS)
    .map(([startAt, endAt]) => ({ masterId, startAt, endAt }));
}

export interface TodayView {
  /** Visits going on right now. */
  current: AdminBookingDto[];
  /** Visits still to start today, the nearest first. */
  next: AdminBookingDto[];
  /** The nearest free window of every master. */
  free: FreeWindow[];
}

/** «Зараз», «Далі» and «Вільно» of S-ADM-HOME. */
export function todayView(s: AdminScheduleDto, masterIds: readonly string[], date: string, tz: string, now: number): TodayView {
  const day = dayBookings(s.bookings, date, tz).filter((b) => masterIds.includes(b.masterId));
  return {
    current: day.filter((b) => b.startAt <= now && b.endAt > now && b.status !== "no_show"),
    next: day.filter((b) => b.startAt > now && holdsTime(b)),
    free: masterIds.flatMap((id) => freeWindows(s, id, date, tz, now).slice(0, 1)).sort((a, b) => a.startAt - b.startAt),
  };
}

/** The master's card on top: the visit going on (unless already marked), else the next one of the day. */
export function masterFocus(day: readonly AdminBookingDto[], now: number): AdminBookingDto | null {
  return day.find((b) => b.startAt <= now && b.endAt > now && b.status === "confirmed") ?? day.find((b) => b.startAt > now && holdsTime(b)) ?? null;
}

/** Start and end in minutes of the day the visit starts on. */
export function visitMinutes(b: { startAt: number; endAt: number }, tz: string): { start: number; end: number } {
  const start = utcToLocal(b.startAt, tz).minute;
  return { start, end: start + Math.round((b.endAt - b.startAt) / MINUTE_MS) };
}

/** A finger's width and the lowest block that fits a line of text, px. */
export const TAP_PX = 44;
const LINE_PX = 33;
/** Free minutes counted before the first visit and after the last one. */
const EDGE_MIN = 15;

/** Where a tap still opens each visit, in minutes: the visit itself and up to half of the free time on either side. */
export function tapZones(list: readonly { startAt: number; endAt: number }[], tz: string): { start: number; end: number }[] {
  const m = list.map((b) => visitMinutes(b, tz));
  return m.map((v, i) => {
    const before = m[i - 1];
    const after = m[i + 1];
    return { start: before ? v.start - Math.max(0, v.start - before.end) / 2 : v.start - EDGE_MIN, end: after ? v.end + Math.max(0, after.start - v.end) / 2 : v.end + EDGE_MIN };
  });
}

/** Height of an hour: short visits make the day taller, so each can be read and hit with a finger. */
export function timelineHourPx(list: readonly { startAt: number; endAt: number }[], tz: string): number {
  const zones = tapZones(list, tz);
  const need = list.map((b, i) => {
    const v = visitMinutes(b, tz);
    const zone = zones[i]!;
    return Math.max((LINE_PX * 60) / Math.max(5, v.end - v.start), (TAP_PX * 60) / Math.max(5, zone.end - zone.start));
  });
  return Math.ceil(Math.min(180, Math.max(96, ...need)));
}

/** Whole hours the master's day is drawn in: all its visits and the present moment, but at most two idle hours before the first visit. */
export function timelineBounds(list: readonly { startAt: number; endAt: number }[], tz: string, nowMin: number | null): { from: number; to: number } {
  const m = list.map((b) => visitMinutes(b, tz));
  const first = Math.min(...m.map((x) => x.start));
  const last = Math.max(...m.map((x) => x.end));
  const from = nowMin === null ? first : Math.max(Math.min(first, nowMin), first - 120);
  return { from: Math.floor(from / 60) * 60, to: Math.ceil(Math.max(last, nowMin ?? 0) / 60) * 60 };
}

/** Bookings that wait: the ones to approve first, then those waiting for the payment; each by time. */
export function needAttention(list: readonly AdminBookingDto[], now: number): AdminBookingDto[] {
  const rank = (b: AdminBookingDto) => (b.status === "pending_approval" ? 0 : 1);
  return list.filter((b) => (b.status === "pending_approval" || b.status === "pending_payment") && b.startAt > now).sort((a, b) => rank(a) - rank(b) || a.startAt - b.startAt);
}

/** The longest range one schedule request may cover (the server's limit). */
const MAX_RANGE_DAYS = 31;

/** The whole booking horizon from today on, cut into ranges the server accepts. */
export function horizonRanges(today: string, horizonDays: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let d = 0; d <= horizonDays; d += MAX_RANGE_DAYS) out.push({ from: addDays(today, d), to: addDays(today, Math.min(d + MAX_RANGE_DAYS - 1, horizonDays)) });
  return out;
}

export interface DayStats {
  count: number;
  /** Money expected or earned that day (no-shows excluded). */
  revenueMinor: number;
  /** Booked share of working time, 0–100. */
  loadPct: number;
}

export function dayStats(s: AdminScheduleDto, masterIds: readonly string[], date: string, tz: string): DayStats {
  let count = 0;
  let revenueMinor = 0;
  let booked = 0;
  let work = 0;
  for (const id of masterIds) {
    const list = dayBookings(s.bookings, date, tz, id);
    count += list.length;
    for (const b of list) {
      if (b.status !== "no_show") revenueMinor += b.totalMinor;
      booked += b.endAt - b.startAt;
    }
    work += workSpans(s, id, date, tz).reduce((sum, [a, b]) => sum + b - a, 0);
  }
  return { count, revenueMinor, loadPct: work > 0 ? Math.min(100, Math.round((booked / work) * 100)) : booked > 0 ? 100 : 0 };
}

export type TimeIssue = { code: "OUT_OF_HOURS" } | { code: "OVERLAP"; booking: AdminBookingDto };

export interface TimeQuery {
  masterId: string;
  date: string;
  tz: string;
  durationMin: number;
  /** The booking being moved does not block itself. */
  ignoreId?: string;
}

/** Why the visit can't start at `startAt`; null = it can. */
export function timeIssue(s: AdminScheduleDto, q: TimeQuery, startAt: number): TimeIssue | null {
  const wd = weekday(q.date);
  const mine = (r: { masterId: string; weekday: number }) => r.masterId === q.masterId && r.weekday === wd;
  const busy = s.bookings.filter((b) => b.masterId === q.masterId && b.id !== q.ignoreId && holdsTime(b));
  const issue = adminTimeIssue({
    date: q.date,
    tz: q.tz,
    startAt,
    endAt: startAt + q.durationMin * MINUTE_MS,
    hours: s.hours.filter(mine),
    breaks: s.breaks.filter(mine),
    timeOff: s.timeOff.filter((o) => o.masterId === q.masterId),
    busy: busy.map((b) => ({ ref: b.id, startAt: b.startAt, endAt: b.endAt })),
    bufferMin: s.bufferMin,
  });
  if (issue?.code !== "OVERLAP") return issue;
  const booking = busy.find((b) => b.id === issue.ref);
  return booking ? { code: "OVERLAP", booking } : { code: "OUT_OF_HOURS" };
}

/** Times of the working day on the 15-minute scale; busy ones stay in the list (grey, S-ADM-NEW). */
export function timeOptions(s: AdminScheduleDto, q: TimeQuery, now: number): { startAt: number; busy: AdminBookingDto | null }[] {
  const out: { startAt: number; busy: AdminBookingDto | null }[] = [];
  for (let m = 0; m < DAY_MINUTES; m += ADMIN_STEP_MIN) {
    const startAt = localToUtc(q.date, m, q.tz);
    if (startAt < now) continue;
    const issue = timeIssue(s, q, startAt);
    if (issue?.code === "OUT_OF_HOURS") continue;
    out.push({ startAt, busy: issue ? issue.booking : null });
  }
  return out;
}

/** Hours the grid shows, whole hours in minutes: every working range, stretched by visits outside it. */
export function gridBounds(s: AdminScheduleDto, masterIds: readonly string[], date: string, tz: string): { from: number; to: number } {
  const wd = weekday(date);
  const hours = s.hours.filter((h) => masterIds.includes(h.masterId) && h.weekday === wd);
  const visits = masterIds.flatMap((id) => dayBookings(s.bookings, date, tz, id));
  const starts = [...hours.map((h) => h.startMin), ...visits.map((b) => utcToLocal(b.startAt, tz).minute)];
  const ends = [...hours.map((h) => h.endMin), ...visits.map((b) => Math.max(utcToLocal(b.endAt, tz).minute, utcToLocal(b.startAt, tz).minute + ADMIN_STEP_MIN))];
  if (starts.length === 0) return { from: 9 * 60, to: 18 * 60 };
  return { from: Math.floor(Math.min(...starts) / 60) * 60, to: Math.min(DAY_MINUTES, Math.ceil(Math.max(...ends) / 60) * 60) };
}

/** «Євген Данилюк» → «Євген Д.» for a narrow block of the grid; one word stays as it is. */
export function shortName(name: string): string {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  const initial = rest[rest.length - 1]?.[0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

/** What fits into a block of this height without cutting a line in half: name 16 px, the other lines 16 px, padding 10. */
export function blockLines(px: number): { name: 1 | 2; time: boolean; service: 0 | 1 | 2 } {
  const lines = Math.floor((px - 10) / 16);
  if (lines < 2) return { name: 1, time: false, service: 0 };
  if (lines === 2) return { name: 1, time: true, service: 0 };
  if (lines === 3) return { name: 1, time: true, service: 1 };
  if (lines === 4) return { name: 2, time: true, service: 1 };
  return { name: 2, time: true, service: 2 };
}
