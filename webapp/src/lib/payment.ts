// S-PAY-WAIT without React: what the server's answer means for the screen.
import type { PaymentStateDto } from "../../../shared/types";

/** Any number that passes the Luhn check works in the bank's test environment (07-payments §3.1). Never split between lines. */
export const TEST_CARD = "4111 1111 1111 1111 · 12/30 · 123".replace(/ /g, "\u00a0");

export type PayStage =
  | "waiting"
  /** The bank refused; the time is still held. */
  | "failed"
  | "expired"
  /** E5: paid, but the time had been taken. */
  | "late"
  | "done"
  /** Cancelled meanwhile. */
  | "gone";

export function payStage(s: PaymentStateDto): PayStage {
  if (s.bookingStatus === "pending_payment") return s.paymentStatus === "failure" ? "failed" : "waiting";
  if (s.bookingStatus === "expired") return s.refunding ? "late" : "expired";
  return s.bookingStatus === "cancelled_client" || s.bookingStatus === "cancelled_salon" ? "gone" : "done";
}

/** "14:05". */
export function clockLeft(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
