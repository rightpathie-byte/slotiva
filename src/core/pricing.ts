// Booking sum, payment mode and prepayment (02-prd §4, 08-quality §2.4). Kopiyky only, no fractions.
import type { BookingStatus, PaymentMode, PrepayType, ServicePaymentMode } from "../../shared/types";
import { ceilToUah, MINOR_PER_UAH } from "./money";

export interface PricedItem {
  priceMinor: number;
  durationMin: number;
  paymentMode: ServicePaymentMode;
}

/** Sum of prices and durations of the chosen services (up to 3 in a row, SL-08). */
export function totals(items: readonly Pick<PricedItem, "priceMinor" | "durationMin">[]): { totalMinor: number; durationMin: number } {
  let totalMinor = 0;
  let durationMin = 0;
  for (const i of items) {
    totalMinor += i.priceMinor;
    durationMin += i.durationMin;
  }
  return { totalMinor, durationMin };
}

const STRENGTH: Record<PaymentMode, number> = { onsite: 0, deposit: 1, full: 2 };

/**
 * Payment mode of a booking: each service's own mode (`inherit` = the salon's), the strictest wins
 * (full > deposit > onsite). `forcePrepay` (client over the no-show threshold, RU-03) turns onsite into deposit.
 */
export function resolvePaymentMode(items: readonly Pick<PricedItem, "paymentMode">[], salonMode: PaymentMode, forcePrepay = false): PaymentMode {
  let mode: PaymentMode = items.length === 0 ? salonMode : "onsite";
  for (const i of items) {
    const own = i.paymentMode === "inherit" ? salonMode : i.paymentMode;
    if (STRENGTH[own] > STRENGTH[mode]) mode = own;
  }
  if (forcePrepay && mode === "onsite") mode = "deposit";
  return mode;
}

/**
 * One prepayment for a visit to several masters → each booking's share, in proportion to its price: whole hryvnias,
 * together exactly `prepayMinor`, never more than the booking costs.
 */
export function splitPrepay(prepayMinor: number, totals: readonly number[]): number[] {
  const sum = totals.reduce((a, b) => a + b, 0);
  if (sum <= 0 || prepayMinor <= 0) return totals.map(() => 0);
  for (const unit of [MINOR_PER_UAH, 1]) {
    let done = 0;
    let shared = 0;
    const out = totals.map((t, i) => {
      done += t;
      const upTo = i === totals.length - 1 ? prepayMinor : Math.min(prepayMinor, Math.round((prepayMinor * done) / sum / unit) * unit);
      const share = upTo - shared;
      shared = upTo;
      return share;
    });
    if (out.every((s, i) => s >= 0 && s <= (totals[i] ?? 0))) return out;
  }
  return [...totals]; // only when everything is prepaid
}

/**
 * What of the payment with the salon now belongs to this booking. `paymentMinor` = the sum of the booking's own payment
 * or of the one for the whole visit, refunds taken off.
 */
export function paidShare(b: { groupId: string | null; status: BookingStatus; lateCancel: boolean; prepayMinor: number }, paymentMinor: number): number {
  if (b.groupId === null) return paymentMinor;
  const refunded = (b.status === "cancelled_client" || b.status === "cancelled_salon" || b.status === "expired") && !b.lateCancel;
  return refunded ? 0 : Math.min(b.prepayMinor, paymentMinor);
}

export interface PrepayRule {
  prepayType: PrepayType;
  /** fixed: kopiyky; percent: 1–100. */
  prepayValue: number;
}

/**
 * Amount to pay online now, kopiyky.
 * - onsite → 0; full → the whole sum (PR-04);
 * - deposit, fixed → the fixed sum, but never more than the booking (PR-01);
 * - deposit, percent → percent of the sum rounded UP to a whole hryvnia (PR-02), at least 1 грн (PR-03),
 *   never more than the booking.
 */
export function prepayAmount(totalMinor: number, mode: PaymentMode, rule: PrepayRule): number {
  if (mode === "onsite" || totalMinor <= 0) return 0;
  if (mode === "full") return totalMinor;
  if (rule.prepayType === "fixed") return Math.min(rule.prepayValue, totalMinor);
  const raw = Math.ceil((totalMinor * rule.prepayValue) / 100);
  return Math.min(totalMinor, Math.max(MINOR_PER_UAH, ceilToUah(raw)));
}
