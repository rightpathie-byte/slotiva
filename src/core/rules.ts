// Client limits, deadlines and cancellation outcomes (02-prd §4, 06-architecture §9.4, 08-quality §2.3).
// Pure functions: the repository counts, this file decides.
import type { BookingStatus, ErrorCode, PaymentMode, SalonSettings } from "../../shared/types";
import { occupiesTime } from "./slots";
import { HOUR_MS } from "./time";

export interface ClientStanding {
  blocked: boolean;
  noShowCount: number;
  lateCancelCount: number;
}

/** No-shows + late cancellations reached the threshold → "pay on site" is no longer offered (RU-03). */
export function mustPrepay(client: ClientStanding, prepayThreshold: number): boolean {
  return client.noShowCount + client.lateCancelCount >= prepayThreshold;
}

/** A booking that counts toward the active limit: still ahead and holding time. */
export function isActiveBooking(b: { startAt: number; status: BookingStatus; holdUntil: number | null }, now: number): boolean {
  return b.startAt > now && occupiesTime(b.status, b.holdUntil, now);
}

export interface CanBookInput {
  client: ClientStanding;
  /** Client's future confirmed / pending_* bookings (isActiveBooking). */
  activeCount: number;
  settings: Pick<SalonSettings, "maxActive" | "prepayThreshold">;
  /** Payment mode the booking would get without the threshold rule. */
  paymentMode: PaymentMode;
  /** Admin books for the client: limits don't apply (§9.4). */
  byAdmin: boolean;
}

/** null = may book; otherwise the API error code (RU-01, RU-02, RU-03). */
export function checkCanBook(input: CanBookInput): ErrorCode | null {
  if (input.byAdmin) return null;
  if (input.client.blocked) return "CLIENT_BLOCKED";
  if (input.activeCount >= input.settings.maxActive) return "LIMIT_ACTIVE";
  if (input.paymentMode === "onsite" && mustPrepay(input.client, input.settings.prepayThreshold)) return "PREPAY_REQUIRED";
  return null;
}

/** Moment "start − N hours": free cancel/reschedule before it. */
export function cancelDeadlineAt(startAt: number, cancelDeadlineH: number): number {
  return startAt - cancelDeadlineH * HOUR_MS;
}

/** Reschedule after the deadline is not allowed for the client (RU-05, decision 24). */
export function checkCanReschedule(input: { now: number; cancelDeadlineAt: number; byAdmin: boolean }): ErrorCode | null {
  if (input.byAdmin) return null;
  return input.now < input.cancelDeadlineAt ? null : "DEADLINE_PASSED";
}

export interface CancelOutcome {
  status: Extract<BookingStatus, "cancelled_client" | "cancelled_salon">;
  /** The booking's `late_cancel` flag. */
  lateCancel: boolean;
  /** +1 to the client's late_cancel_count, or 0. */
  lateCancelDelta: 0 | 1;
  /** Kopiyky to give back from what was paid online. */
  refundMinor: number;
}

/**
 * Cancellation (RU-04, RU-06, decision 24):
 * - client before the deadline → full refund;
 * - client after the deadline → allowed, but no refund, late_cancel = 1, counter +1;
 * - client, but the booking was never confirmed → full refund, nothing counted;
 * - salon (incl. a master's sick day) → full refund regardless of the deadline, nothing counted against the client.
 */
export function cancellationOutcome(input: { by: "client" | "salon"; now: number; cancelDeadlineAt: number; paidMinor: number; unconfirmed?: boolean }): CancelOutcome {
  if (input.by === "salon") return { status: "cancelled_salon", lateCancel: false, lateCancelDelta: 0, refundMinor: input.paidMinor };
  // Not paid yet (decision 78) or not approved by the salon yet (decision 122): there is no visit to be late for.
  const late = input.now >= input.cancelDeadlineAt && !input.unconfirmed;
  return late
    ? { status: "cancelled_client", lateCancel: true, lateCancelDelta: 1, refundMinor: 0 }
    : { status: "cancelled_client", lateCancel: false, lateCancelDelta: 0, refundMinor: input.paidMinor };
}

export type AttendanceMark = "arrived" | "no-show";

/**
 * «Прийшов» / «Не прийшов» (A-02, M-02, E3) — only once the visit has started. A wrong mark can be switched;
 * the no-show counter follows: → no_show +1, no_show → completed −1. null = not allowed now.
 */
export function attendanceChange(
  mark: AttendanceMark,
  b: { status: BookingStatus; startAt: number },
  now: number,
): { status: "completed" | "no_show"; noShowDelta: -1 | 0 | 1 } | null {
  if (b.startAt > now) return null;
  if (mark === "arrived") {
    if (b.status === "confirmed") return { status: "completed", noShowDelta: 0 };
    if (b.status === "no_show") return { status: "completed", noShowDelta: -1 };
    return null;
  }
  if (b.status === "confirmed" || b.status === "completed") return { status: "no_show", noShowDelta: 1 };
  return null;
}

/** The salon may cancel or move a visit that has not started and still holds time (deadline does not apply). */
export function salonCanChange(b: { status: BookingStatus; startAt: number; holdUntil: number | null }, now: number): boolean {
  return b.startAt > now && occupiesTime(b.status, b.holdUntil, now);
}
