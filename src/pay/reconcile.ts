// The one way a provider status changes our data: applyPaymentState, called by the webhook (§6) and by all three
// levels of reconciliation (§7: S-PAY-WAIT poll, cron, the end of the hold). Also refunds (§8).
// Functions return the notifications to send; the caller decides when (after the response, or at once in the cron).
import { parseSettings, type PaymentStatus } from "../../shared/types";
import { notify, type NotifyEvent } from "../bot/notify";
import { planBookingJobs } from "../core/jobs";
import { logError } from "../core/log";
import { mustPrepay } from "../core/rules";
import { MINUTE_MS } from "../core/time";
import { dataSourceFor } from "../data/source";
import type { Db } from "../db/client";
import { getBooking } from "../db/repos/bookings";
import { getClient } from "../db/repos/clients";
import {
  applySuccess,
  claimCheck,
  expirePayments,
  expireUnpaid,
  getPayment,
  movePayment,
  PAYABLE,
  paymentsOf,
  retakeRefund,
  setRefund,
} from "../db/repos/payments";
import { getTenant } from "../db/repos/tenants";
import type { Booking, Client, Payment, Tenant } from "../db/schema";
import type { Env } from "../env";
import { queueSheetSync } from "../scheduler/enqueue";
import { paymentProvider, ProviderError, type PaymentProvider, type ProviderState } from "./provider";
import { decide } from "./state";

export interface PayDeps {
  env: Env;
  db: Db;
  now: number;
  /** null = online payments are not configured. */
  provider: PaymentProvider | null;
}

export function payDeps(env: Env, db: Db, now: number): PayDeps {
  return { env, db, now, provider: paymentProvider(env) };
}

/** Refund calls without an answer before a person has to do it. */
const MAX_REFUND_TRIES = 5;
/** The hold is over but the provider does not answer: wait this long, then release the booking anyway. */
const EXPIRE_PATIENCE_MS = 5 * MINUTE_MS;

// ---------- a provider status → payment and booking ----------

export async function applyPaymentState(deps: PayDeps, payment: Payment, state: ProviderState): Promise<NotifyEvent[]> {
  const { db, now } = deps;
  const d = decide(payment, state);
  const at = { providerModifiedAt: state.modifiedAt };

  if (d.do === "ignore") {
    if (d.why === "not-allowed") logError("pay", new Error(`ignored change ${payment.status} → ${state.status}`));
    return refundNews(deps, payment, state);
  }

  const booking = await getBooking(db, payment.tenantId, payment.bookingId);
  const tenant = booking && (await getTenant(db, payment.tenantId));
  if (!booking || !tenant) return []; // the demo sandbox is gone

  if (d.do === "refunded") {
    await movePayment(db, payment.tenantId, payment, { status: "success", refundedMinor: d.refundedMinor, ...at }, now);
    return refundNews(deps, payment, state);
  }

  if (d.do === "mismatch") {
    logError("pay", new Error(`ALARM: paid ${state.amountMinor} (${state.ccy}), expected ${payment.amountMinor}`));
    const moved = await movePayment(db, payment.tenantId, payment, { status: "failure", ...at }, now);
    return moved ? [{ kind: "payMismatch", booking, amountMinor: state.amountMinor }] : [];
  }

  if (d.to === "success") {
    const settings = parseSettings(tenant.settings);
    const moved = await applySuccess(db, payment.tenantId, payment, booking, {
      now,
      providerModifiedAt: state.modifiedAt,
      bufferMin: settings.bufferMin,
      confirmAs: settings.manualApproval ? "pending_approval" : "confirmed",
      jobs: planBookingJobs({ startAt: booking.startAt, endAt: booking.endAt, now, reviewDelayH: settings.reviewDelayH, holdUntil: null }),
    });
    if (!moved) return []; // a parallel webhook or poll did it
    return afterSuccess(deps, tenant, payment);
  }

  if (d.to === "reversed") {
    const moved = await movePayment(db, payment.tenantId, payment, { status: "reversed", refundedMinor: payment.amountMinor, refundStatus: "done", ...at }, now);
    if (moved) await queueSheetSync({ env: deps.env, db, tenant, now }, [booking.id]);
    return [];
  }

  // processing, failure, expired
  const moved = await movePayment(db, payment.tenantId, payment, { status: d.to, ...at }, now);
  const held = booking.status === "pending_payment" && booking.holdUntil !== null && booking.holdUntil > now;
  if (!moved || d.to !== "failure" || !held) return [];
  const client = await getClient(db, tenant.id, booking.clientId);
  const canPayOnsite = client !== null && mayPayOnsite(booking, "failure", client, tenant, now);
  return [{ kind: "payFailed", booking, pageUrl: payment.pageUrl, canPayOnsite }];
}

/**
 * «Оплачу на місці» (decision 76): after a failed try, if only a part is asked in advance and the client is not
 * over the no-show threshold.
 */
export function mayPayOnsite(booking: Booking, lastPayment: PaymentStatus | undefined, client: Client, tenant: Tenant, now: number): boolean {
  const held = booking.status === "pending_payment" && booking.holdUntil !== null && booking.holdUntil > now;
  return held && booking.paymentMode === "deposit" && lastPayment === "failure" && !mustPrepay(client, parseSettings(tenant.settings).prepayThreshold);
}

async function afterSuccess(deps: PayDeps, tenant: Tenant, before: Payment): Promise<NotifyEvent[]> {
  const { db, now } = deps;
  const [booking, payment] = await Promise.all([getBooking(db, tenant.id, before.bookingId), getPayment(db, tenant.id, before.id)]);
  if (!booking || !payment) return [];
  await queueSheetSync({ env: deps.env, db, tenant, now }, [booking.id]);
  if (payment.refundStatus !== "requested") return [{ kind: "paid", booking, amountMinor: payment.amountMinor }];
  // The money confirmed nothing: back it goes.
  return [{ kind: "paidTooLate", booking, amountMinor: payment.amountMinor }, ...(await sendRefund(deps, payment))];
}

/** Our refund, as the provider sees it now. */
async function refundNews(deps: PayDeps, payment: Payment, state: ProviderState): Promise<NotifyEvent[]> {
  if (payment.refundStatus !== "processing" && payment.refundStatus !== "requested") return [];
  const ours = state.refunds.find((r) => r.extRef === payment.refundExtRef);
  if (state.status === "reversed" || ours?.status === "success" || (state.status === "success" && state.finalAmountMinor === 0)) {
    await setRefund(deps.db, payment.tenantId, payment, { refundStatus: "done", refundedMinor: payment.amountMinor }, deps.now);
    return [];
  }
  if (ours?.status === "failure") return refundFailed(deps, payment);
  return [];
}

/** Asks the provider and applies the answer. null = no answer: try again later. */
export async function checkPayment(deps: PayDeps, payment: Payment): Promise<NotifyEvent[] | null> {
  if (!deps.provider || !payment.providerInvoiceId) return [];
  try {
    return await applyPaymentState(deps, payment, await deps.provider.getStatus(payment.providerInvoiceId));
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    if (e.status !== 429) logError("pay", e);
    return null;
  }
}

// ---------- invoices nobody needs ----------

/** Cancels the booking's open invoices at the provider. If one was paid this very second, its webhook decides. */
export async function closeInvoices(deps: PayDeps, tenantId: string, list: readonly Payment[]): Promise<void> {
  const closed: string[] = [];
  for (const p of list.filter((x) => PAYABLE.includes(x.status))) {
    if (deps.provider && p.providerInvoiceId) {
      try {
        await deps.provider.cancelInvoice(p.providerInvoiceId);
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        logError("pay", e);
        continue; // it lives no longer than the hold; the cron keeps an eye on it until then
      }
    }
    closed.push(p.id);
  }
  await expirePayments(deps.db, tenantId, closed, deps.now);
}

/** The hold is over (PA-10): ask the provider first; only an unpaid booking is released. "later" = no answer yet. */
export async function expireBooking(deps: PayDeps, booking: Booking): Promise<NotifyEvent[] | "later"> {
  const { db, now } = deps;
  if (booking.status !== "pending_payment" || (booking.holdUntil ?? 0) > now) return [];
  const tenantId = booking.tenantId;
  const open = (await paymentsOf(db, tenantId, booking.id)).filter((p) => PAYABLE.includes(p.status));
  const events: NotifyEvent[] = [];
  for (const p of open) {
    const news = await checkPayment(deps, p);
    if (news === null && now - (booking.holdUntil ?? 0) < EXPIRE_PATIENCE_MS) return "later";
    // A failed try is no news any more: the time is up anyway.
    events.push(...(news ?? []).filter((e) => e.kind !== "payFailed"));
  }
  const left = open.length > 0 ? (await paymentsOf(db, tenantId, booking.id)).filter((p) => PAYABLE.includes(p.status)) : [];
  // Released first, so that a parallel run or poll stops here; then the bank page is closed. Paid just now → nothing to release.
  if (!(await expireUnpaid(db, tenantId, booking.id, now))) return events;
  await closeInvoices(deps, tenantId, left);
  const [fresh, tenant] = await Promise.all([getBooking(db, tenantId, booking.id), getTenant(db, tenantId)]);
  if (!fresh || !tenant) return events;
  await queueSheetSync({ env: deps.env, db, tenant, now }, [booking.id]);
  return [...events, { kind: "payExpired", booking: fresh }];
}

// ---------- refunds (§8) ----------

/** After any cancellation: closes unpaid invoices, sends the refund the cancel batch asked for. */
export async function settleCancelled(deps: PayDeps, tenantId: string, bookingId: string): Promise<NotifyEvent[]> {
  const list = await paymentsOf(deps.db, tenantId, bookingId);
  if (list.length === 0) return [];
  await closeInvoices(deps, tenantId, list);
  const events: NotifyEvent[] = [];
  for (const p of list) if (p.refundStatus === "requested") events.push(...(await sendRefund(deps, p)));
  return events;
}

/** Calls the provider for a payment in `requested`. The caller is the only one who may (it made or retook the request). */
async function sendRefund(deps: PayDeps, payment: Payment): Promise<NotifyEvent[]> {
  if (!deps.provider || !payment.providerInvoiceId || !payment.refundExtRef) return refundFailed(deps, payment);
  try {
    const { status } = await deps.provider.refund(payment.providerInvoiceId, payment.amountMinor, payment.refundExtRef);
    if (status === "failure") return refundFailed(deps, payment);
    await setRefund(deps.db, payment.tenantId, payment, status === "success" ? { refundStatus: "done", refundedMinor: payment.amountMinor } : { refundStatus: "processing" }, deps.now);
    return [];
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    logError("pay", e);
    return e.temporary ? [] : refundFailed(deps, payment); // no answer: the cron checks and repeats
  }
}

async function refundFailed(deps: PayDeps, payment: Payment): Promise<NotifyEvent[]> {
  if (!(await setRefund(deps.db, payment.tenantId, payment, { refundStatus: "failed" }, deps.now))) return [];
  const booking = await getBooking(deps.db, payment.tenantId, payment.bookingId);
  return booking ? [{ kind: "refundFailed", booking, amountMinor: payment.amountMinor }] : [];
}

/** Cron: where is our refund? A request that never reached the provider is sent again — after asking, never blindly. */
export async function checkRefund(deps: PayDeps, payment: Payment): Promise<NotifyEvent[]> {
  if (!(await claimCheck(deps.db, payment.tenantId, payment, MINUTE_MS, deps.now))) return [];
  if (!deps.provider || !payment.providerInvoiceId) return refundFailed(deps, payment);
  let state: ProviderState;
  try {
    state = await deps.provider.getStatus(payment.providerInvoiceId);
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    if (e.status !== 429) logError("pay", e);
    return [];
  }
  const events = await applyPaymentState(deps, payment, state);
  const known = state.status === "reversed" || state.finalAmountMinor < payment.amountMinor || state.refunds.some((r) => r.extRef === payment.refundExtRef);
  if (payment.refundStatus !== "requested" || known) return events;
  const n = Number(/_(\d+)$/.exec(payment.refundExtRef ?? "")?.[1] ?? 1) + 1;
  if (n > MAX_REFUND_TRIES) return refundFailed(deps, payment);
  const refundExtRef = `rf_${payment.id}_${n}`;
  if (!(await retakeRefund(deps.db, payment.tenantId, payment, refundExtRef, deps.now))) return [];
  return sendRefund(deps, { ...payment, refundExtRef });
}

// ---------- telling people ----------

/** Sends the notifications of the functions above. Nobody acted in the app, so everyone concerned gets theirs. */
export async function tell(deps: Pick<PayDeps, "env" | "db" | "now">, tenantId: string, events: readonly NotifyEvent[]): Promise<void> {
  if (events.length === 0) return;
  const tenant = await getTenant(deps.db, tenantId);
  if (!tenant) return;
  for (const e of events) await notify({ env: deps.env, db: deps.db, tenant, source: dataSourceFor(deps.db, tenant, deps.now) }, e, { tgId: 0, as: "client" });
}
