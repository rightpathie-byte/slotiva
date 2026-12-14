// Which scheduled jobs a booking gets (06-architecture §8.3; E12, E13, E14). Pure function.
import type { JobKind } from "../../shared/types";
import { HOUR_MS } from "./time";

export interface PlannedBookingJob {
  kind: Extract<JobKind, "reminder24" | "reminder2" | "review" | "expire_payment">;
  runAt: number;
}

/** Kinds that follow the booking's time: re-planned on reschedule, cancelled on cancel. */
export const BOOKING_TIME_JOBS = ["reminder24", "reminder2", "review"] as const;

export function planBookingJobs(input: {
  startAt: number;
  endAt: number;
  now: number;
  reviewDelayH: number;
  /** pending_payment: the hold ends here → expire_payment. */
  holdUntil: number | null;
}): PlannedBookingJob[] {
  const out: PlannedBookingJob[] = [];
  // Less than 24 h / 2 h ahead → that reminder is simply not planned (E12, E13).
  const r24 = input.startAt - 24 * HOUR_MS;
  if (r24 > input.now) out.push({ kind: "reminder24", runAt: r24 });
  const r2 = input.startAt - 2 * HOUR_MS;
  if (r2 > input.now) out.push({ kind: "reminder2", runAt: r2 });
  out.push({ kind: "review", runAt: input.endAt + input.reviewDelayH * HOUR_MS });
  if (input.holdUntil !== null) out.push({ kind: "expire_payment", runAt: input.holdUntil });
  return out;
}
