// What a provider's status means for a payment (07-payments §5.1, §6 steps 5–6). Pure: no database, no clock.
import type { PaymentStatus } from "../../shared/types";
import type { ProviderState } from "./provider";

const UAH = 980;

/** Allowed changes; everything else is ignored. */
const MOVES: Record<PaymentStatus, readonly PaymentStatus[]> = {
  created: ["processing", "success", "failure", "expired"],
  processing: ["success", "failure", "expired"],
  failure: ["success"], // another try on the same page
  expired: ["success"], // a late payment (E5)
  success: ["reversed"],
  reversed: [],
};

export interface PaymentView {
  status: PaymentStatus;
  amountMinor: number;
  refundedMinor: number;
  providerModifiedAt: number | null;
}

export type Decision =
  /** Nothing new, or older than what we know (events may come in any order). */
  | { do: "ignore"; why: "stale" | "same" | "not-allowed" }
  | { do: "move"; to: PaymentStatus }
  /** Paid, but not the sum or currency we asked for: never confirms a booking (PA-07). */
  | { do: "mismatch" }
  /** Still paid; part of the money has gone back. */
  | { do: "refunded"; refundedMinor: number };

/**
 * An event with the SAME time as the last one is judged by the allowed changes, not dropped: `processing` and
 * `success` may carry one timestamp, and the payment would be lost for good (decision 75).
 */
export function decide(p: PaymentView, s: ProviderState): Decision {
  if (p.providerModifiedAt !== null && s.modifiedAt < p.providerModifiedAt) return { do: "ignore", why: "stale" };
  if (s.status === "success" && p.status === "success") {
    const refundedMinor = Math.max(0, p.amountMinor - s.finalAmountMinor);
    return refundedMinor > p.refundedMinor ? { do: "refunded", refundedMinor } : { do: "ignore", why: "same" };
  }
  if (s.status === p.status) return { do: "ignore", why: "same" };
  // Nothing was paid, and still nothing is: a failed page runs out, a closed one reports its last try.
  if ((p.status === "failure" || p.status === "expired") && s.status !== "success" && s.status !== "reversed") return { do: "ignore", why: "same" };
  if (!MOVES[p.status].includes(s.status)) return { do: "ignore", why: "not-allowed" };
  if (s.status === "success" && (s.amountMinor !== p.amountMinor || s.ccy !== UAH)) return p.status === "failure" ? { do: "ignore", why: "same" } : { do: "mismatch" };
  return { do: "move", to: s.status };
}
