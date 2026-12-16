// The client's side of a payment: opening an invoice, S-PAY-WAIT status, «Оплачу на місці» (F-C3, E4).
import { parseSettings, type PaymentStateDto } from "../../shared/types";
import { fail } from "../api/errors";
import type { NotifyEvent } from "../bot/notify";
import { formatDateShort, formatTime } from "../core/format";
import { newId } from "../core/ids";
import { logError } from "../core/log";
import { bookingItemsFor, getBooking, visitBookings } from "../db/repos/bookings";
import { CHECK_INTERVAL_MS, claimCheck, dropPayment, PAYABLE, payKey, paymentsOf, reserveInvoice, setInvoice, switchToOnsite } from "../db/repos/payments";
import type { Booking, Client, Payment, Tenant } from "../db/schema";
import { t, type Lang } from "../texts/i18n";
import { ProviderError } from "./provider";
import { checkPayment, closeInvoices, expireBooking, mayPayOnsite, type PayDeps } from "./reconcile";

/** Enough for three services; the bank shows it on the payment page and in the statement. */
const MAX_DESCRIPTION = 200;

const isHeld = (b: Booking, now: number) => b.status === "pending_payment" && b.holdUntil !== null && b.holdUntil > now;
const payable = (list: readonly Payment[]) => list.find((p) => PAYABLE.includes(p.status) && p.pageUrl);

/**
 * The page where the booking can be paid: the open invoice, or a new one for the rest of the hold. The sum comes
 * from the booking (all bookings of the visit: one invoice for everything), never from the request. PAYMENT_FAILED = the provider is unavailable.
 */
export async function openInvoice(deps: PayDeps, tenant: Tenant, booking: Booking, lang: Lang): Promise<string> {
  const { db, env, now, provider } = deps;
  if (!isHeld(booking, now)) fail("VALIDATION", { fields: ["status"] });
  const open = payable(await paymentsOf(db, tenant.id, booking));
  if (open?.pageUrl) return open.pageUrl;
  if (!provider) fail("PAYMENT_FAILED");

  const id = newId();
  const kind = booking.paymentMode === "full" ? "full" : "deposit";
  const visit = await visitBookings(db, tenant.id, booking);
  const amountMinor = visit.reduce((n, b) => n + b.prepayMinor, 0);
  if (!(await reserveInvoice(db, tenant.id, { id, bookingId: payKey(booking), provider: provider.id, kind, amountMinor }, now))) fail("RATE_LIMITED");
  const itemsOf = await bookingItemsFor(
    db,
    tenant.id,
    visit.map((b) => b.id),
  );
  const items = visit.flatMap((b) => itemsOf.get(b.id) ?? []);
  const startAt = visit[0]?.startAt ?? booking.startAt;
  const base = env.PUBLIC_URL.replace(/\/+$/, "");
  try {
    const invoice = await provider.createInvoice({
      paymentId: id,
      amountMinor,
      // Plain text for the bank: joined here, because t() escapes values for HTML.
      description: `${t(lang, kind === "full" ? "pay.purpose.full" : "pay.purpose.deposit")}: ${items.map((i) => (lang === "en" ? i.nameEn : i.nameUk)).join(", ")}, ${formatDateShort(startAt, tenant.timezone, lang)} ${formatTime(startAt, tenant.timezone, lang)}`.slice(0, MAX_DESCRIPTION),
      redirectUrl: `${base}/pay/return?b=${encodeURIComponent(payKey(booking))}&l=${lang}`,
      webhookUrl: `${base}/pay/${provider.id}/webhook`,
      validitySec: Math.ceil(((booking.holdUntil as number) - now) / 1000),
    });
    await setInvoice(db, tenant.id, id, invoice);
    return invoice.pageUrl;
  } catch (e) {
    await dropPayment(db, tenant.id, id);
    if (!(e instanceof ProviderError)) throw e;
    logError("pay", e);
    return fail("PAYMENT_FAILED");
  }
}

/** S-PAY-WAIT asks every 3 s; the provider is asked at most every 5 s, and only while there is something to learn. */
export async function paymentState(deps: PayDeps, tenant: Tenant, booking: Booking, client: Client): Promise<{ dto: PaymentStateDto; events: NotifyEvent[] }> {
  const { db, now } = deps;
  const events: NotifyEvent[] = [];
  let b = booking;
  let list = await paymentsOf(db, tenant.id, b);
  if (b.status === "pending_payment") {
    const open = payable(list);
    if (!isHeld(b, now)) {
      const r = await expireBooking(deps, b); // the cron would do the same within a minute
      if (r !== "later") events.push(...r);
    } else if (open && (await claimCheck(db, tenant.id, open, CHECK_INTERVAL_MS, now))) {
      events.push(...((await checkPayment(deps, open)) ?? []));
    }
    b = (await getBooking(db, tenant.id, b.id)) ?? b;
    list = await paymentsOf(db, tenant.id, b);
  }
  const last = list[0];
  return {
    events,
    dto: {
      bookingStatus: b.status,
      holdLeftMs: b.status === "pending_payment" && b.holdUntil !== null ? Math.max(0, b.holdUntil - now) : 0,
      paymentStatus: last?.status ?? null,
      pageUrl: isHeld(b, now) ? (payable(list)?.pageUrl ?? null) : null,
      canPayOnsite: mayPayOnsite(b, last?.status, client, tenant, now),
      refunding: list.some((p) => p.refundStatus !== null),
    },
  };
}

export async function payOnsite(deps: PayDeps, tenant: Tenant, booking: Booking, client: Client): Promise<Booking> {
  const { db, now } = deps;
  const list = await paymentsOf(db, tenant.id, booking);
  if (!mayPayOnsite(booking, list[0]?.status, client, tenant, now)) fail("PREPAY_REQUIRED");
  const manual = parseSettings(tenant.settings).manualApproval;
  if (!(await switchToOnsite(db, tenant.id, booking, manual ? "pending_approval" : "confirmed", now))) fail("VERSION_CONFLICT");
  await closeInvoices(deps, tenant.id, list);
  const fresh = await getBooking(db, tenant.id, booking.id);
  if (!fresh) fail("NOT_FOUND");
  return fresh;
}
