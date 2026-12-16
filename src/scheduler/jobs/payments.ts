// Payments in the cron (07-payments §7): the end of the hold, invoices without a webhook, refunds on their way.
import { MINUTE_MS } from "../../core/time";
import { getBooking } from "../../db/repos/bookings";
import { claimCheck, openRefunds, staleInvoices } from "../../db/repos/payments";
import type { NotifyEvent } from "../../bot/notify";
import { checkPayment, checkRefund, expireBooking, tell, type PayDeps } from "../../pay/reconcile";
import { fits, type Counter } from "../budget";
import { finishJobs, leaseJobs, retryJob } from "../queue";

/** Provider calls per run and kind. */
const MAX_CHECKS = 5;
/** The dearest outcome of one payment (confirmed, with messages to the client, admin and master): measured in tests. */
export const PAYMENT_COST = 24;

/** Telegram messages are not counted one by one: at most 4 per event, 6 for a visit to several masters. */
async function announce(deps: PayDeps, counter: Counter, tenantId: string, events: readonly NotifyEvent[]): Promise<void> {
  counter.n += events.reduce((n, e) => n + (e.booking.groupId ? 6 : 4), 0);
  await tell(deps, tenantId, events);
}

/** expire_payment: one job at a time, so that nothing is leased that will not fit. */
export async function runExpirePayments(deps: PayDeps, counter: Counter): Promise<void> {
  while (fits(counter, PAYMENT_COST)) {
    const [job] = await leaseJobs(deps.db, "expire_payment", deps.now, 1);
    if (!job) return;
    const booking = await getBooking(deps.db, job.tenantId, job.refId);
    const events = booking ? await expireBooking(deps, booking) : [];
    if (events === "later") {
      await retryJob(deps.db, job, deps.now, { runAt: deps.now + MINUTE_MS });
      continue;
    }
    await finishJobs(deps.db, [job.id], deps.now);
    await announce(deps, counter, job.tenantId, events);
  }
}

export async function runPaymentChecks(deps: PayDeps, counter: Counter): Promise<void> {
  if (!deps.provider) return;
  for (const p of await staleInvoices(deps.db, deps.now, MAX_CHECKS)) {
    if (!fits(counter, PAYMENT_COST)) return;
    if (!(await claimCheck(deps.db, p.tenantId, p, MINUTE_MS, deps.now))) continue;
    await announce(deps, counter, p.tenantId, (await checkPayment(deps, p)) ?? []);
  }
}

export async function runRefundChecks(deps: PayDeps, counter: Counter): Promise<void> {
  for (const p of await openRefunds(deps.db, deps.now, MAX_CHECKS)) {
    if (!fits(counter, PAYMENT_COST)) return;
    await announce(deps, counter, p.tenantId, await checkRefund(deps, p));
  }
}
