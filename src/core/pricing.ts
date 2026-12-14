// Booking sum, payment mode and prepayment (02-prd §4, 08-quality §2.4). Kopiyky only, no fractions.
import type { PaymentMode, PrepayType, ServicePaymentMode } from "../../shared/types";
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
