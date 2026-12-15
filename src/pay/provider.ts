// The payment provider interface (07-payments §4). The rest of the code knows only this file: which bank is behind it
// is decided by PAYMENT_PROVIDER.
import type { PaymentStatus } from "../../shared/types";
import type { Env } from "../env";
import { monoProvider } from "./mono";

export interface ProviderInvoice {
  providerInvoiceId: string;
  pageUrl: string;
}

export interface ProviderRefund {
  extRef: string;
  status: "processing" | "success" | "failure";
}

export interface ProviderState {
  providerInvoiceId: string;
  status: PaymentStatus;
  amountMinor: number;
  /** After refunds. */
  finalAmountMinor: number;
  ccy: number;
  /** Unix ms — to drop events older than what we know. */
  modifiedAt: number;
  failureReason?: string;
  /** Refunds the provider knows about. */
  refunds: ProviderRefund[];
}

export interface PaymentProvider {
  readonly id: "mono" | "liqpay" | "wayforpay" | "telegram";
  readonly capabilities: { refund: boolean; partialRefund: boolean; cancelInvoice: boolean; webhook: boolean };
  createInvoice(input: {
    paymentId: string;
    amountMinor: number;
    description: string;
    redirectUrl: string;
    webhookUrl: string;
    validitySec: number;
  }): Promise<ProviderInvoice>;
  getStatus(providerInvoiceId: string): Promise<ProviderState>;
  refund(providerInvoiceId: string, amountMinor: number, extRef: string): Promise<{ status: ProviderRefund["status"] }>;
  cancelInvoice(providerInvoiceId: string): Promise<void>;
  /** Checks the signature and returns the normalized state. Invalid signature → { ok: false }. */
  parseWebhook(rawBody: string, headers: Headers): Promise<{ ok: true; state: ProviderState } | { ok: false }>;
}

/** The provider's answer was not a success. `status` 0 = no answer at all (network, timeout). */
export class ProviderError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number,
  ) {
    super(`${operation}: ${status || "no answer"}`);
    this.name = "ProviderError";
  }
  /** Worth trying again later; otherwise the provider refused the request itself. */
  get temporary(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

/** null = online payments are not configured. */
export function paymentProvider(env: Pick<Env, "PAYMENT_PROVIDER" | "MONO_TOKEN">): PaymentProvider | null {
  return env.PAYMENT_PROVIDER === "mono" && env.MONO_TOKEN ? monoProvider(env.MONO_TOKEN) : null;
}
