// Pure schedule math for the admin and master screens (A-02, A-03): what to show on a day, free windows, load,
// and which times the admin may pick. Working time and overlaps come from src/core/slots.ts — the same rules the
// server applies.
import { TIME_HOLDING_STATUSES, type AdminBookingDto, type AdminScheduleDto, type BookingStatus } from "../../../shared/types";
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

export type AgendaRow = { kind: "booking"; at: number; booking: AdminBookingDto } | { kind: "free"; at: number; window: FreeWindow };

export function agenda(s: AdminScheduleDto, masterIds: readonly string[], date: string, tz: string, now: number): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (const id of masterIds) {
    for (const booking of dayBookings(s.bookings, date, tz, id)) rows.push({ kind: "booking", at: booking.startAt, booking });
    for (const window of freeWindows(s, id, date, tz, now)) rows.push({ kind: "free", at: window.startAt, window });
  }
  // At the same moment visits go before free windows.
  return rows.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "booking" ? -1 : 1));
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
