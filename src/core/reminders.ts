// What to do with a message job that has come due (F-C4, F-C6, E12–E14, E22, JB-08). Pure functions.
import type { BookingStatus } from "../../shared/types";
import { HOUR_MS, localDate, MINUTE_MS } from "./time";

/** A visit becomes «completed» this long after its end (06-architecture §8.3). */
export const COMPLETE_AFTER_MS = HOUR_MS;
/** «Через 2 години» is no longer true with less than this left. */
const MIN_AHEAD_R2_MS = HOUR_MS;
/** A review request this late (the cron stood still for a day) would only surprise. */
const REVIEW_MAX_LATE_MS = 24 * HOUR_MS;

export type Verdict = "send" | "skip" | { later: number };

export interface DueVisit {
  status: BookingStatus;
  startAt: number;
  endAt: number;
}

/** Only a confirmed visit is reminded of, and only while the words of the message are still true. */
export function reminderVerdict(kind: "reminder24" | "reminder2", b: DueVisit, now: number, tz: string): Verdict {
  if (b.status !== "confirmed") return "skip";
  const ahead = b.startAt - now;
  if (kind === "reminder2") return ahead >= MIN_AHEAD_R2_MS ? "send" : "skip";
  return ahead > 0 && localDate(b.startAt, tz) !== localDate(now, tz) ? "send" : "skip"; // «завтра»
}

/** Only a completed visit is asked about. Still «confirmed» → the auto-status comes first. */
export function reviewVerdict(b: DueVisit & { reviewed: boolean }, runAt: number, now: number): Verdict {
  if (b.reviewed || now - runAt > REVIEW_MAX_LATE_MS) return "skip";
  if (b.status === "confirmed") return { later: Math.max(b.endAt + COMPLETE_AFTER_MS, now + MINUTE_MS) };
  return b.status === "completed" ? "send" : "skip";
}
