// When the masters' evening digest is due — by the salon's own clock (JB-07). Pure functions.
import { addDays, hm, localDate, localToUtc, MINUTE_MS } from "./time";

/** Planned this much ahead … */
const AHEAD_MS = 5 * MINUTE_MS;
/** … and still worth sending this late, if the cron stood still. */
const LATE_MS = 120 * MINUTE_MS;

/** The local minutes in which `digestMoment` can answer; may run past midnight. */
export const digestWindow = (at: number) => ({ from: at - AHEAD_MS / MINUTE_MS, to: at + LATE_MS / MINUTE_MS });

/** The moment of the digest if it is due about now, else null. `digestTime`: "HH:MM" of the salon's day. */
export function digestMoment(now: number, tz: string, digestTime: string): number | null {
  const today = localDate(now, tz);
  for (const date of [today, addDays(today, 1), addDays(today, -1)]) {
    const at = localToUtc(date, hm(digestTime), tz);
    if (at <= now + AHEAD_MS && at > now - LATE_MS) return at;
  }
  return null;
}
