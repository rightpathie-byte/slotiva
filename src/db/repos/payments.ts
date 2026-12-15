// Payments: invoices of a booking, the one batch that applies a provider status, refunds and the cron's queries.
// Every status change is conditional on the status we saw, so two webhooks (or a webhook and a poll) can meet safely.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { PaymentKind, PaymentStatus } from "../../../shared/types";
import { newId } from "../../core/ids";
import { MINUTE_MS } from "../../core/time";
import { rawBatch } from "../batch";
import type { Db } from "../client";
import { paymentEvents, payments, type Booking, type Payment } from "../schema";
import type { PlannedJob } from "./jobs";

/** The client can still pay such an invoice (`failure`: another try on the same page). */
export const PAYABLE: readonly PaymentStatus[] = ["created", "processing", "failure"];
/** 07-payments §11. */
export const MAX_INVOICES = 5;
export const INVOICE_INTERVAL_MS = 10_000;
/** A poll from S-PAY-WAIT asks the provider at most this often per payment (PA-11). */
export const CHECK_INTERVAL_MS = 5_000;

const REFUND_REF = sql.raw("'rf_' || id || '_1'");

/** The newest first. */
export async function paymentsOf(db: Db, tenantId: string, bookingId: string): Promise<Payment[]> {
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.bookingId, bookingId)))
    .orderBy(desc(payments.createdAt))
    .all();
}

export async function getPayment(db: Db, tenantId: string, id: string): Promise<Payment | null> {
  return (await db.select().from(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.id, id))).get()) ?? null;
}

/** Money of the booking that is with the salon now. */
export async function paidMinorOf(db: Db, tenantId: string, bookingId: string): Promise<number> {
  return (await paymentsOf(db, tenantId, bookingId)).reduce((n, p) => (p.status === "success" && p.refundStatus === null ? n + p.amountMinor - p.refundedMinor : n), 0);
}

/** The webhook names only the invoice: its id leads to the payment and its tenant. */
export async function findPaymentByInvoice(db: Db, providerInvoiceId: string): Promise<Payment | null> {
  return (await db.select().from(payments).where(eq(payments.providerInvoiceId, providerInvoiceId)).get()) ?? null;
}

// ---------- invoices ----------

/**
 * A row for a new invoice, only within the limits: none made in the last 10 s, at most 5 per booking.
 * false = a limit (or a parallel request won).
 */
export async function reserveInvoice(db: Db, tenantId: string, p: { id: string; bookingId: string; provider: string; kind: PaymentKind; amountMinor: number }, now: number): Promise<boolean> {
  const [r] = await rawBatch(db, [
    sql`insert into payments (id, tenant_id, booking_id, provider, kind, amount_minor, status, refunded_minor, created_at, updated_at)
      select ${p.id}, ${tenantId}, ${p.bookingId}, ${p.provider}, ${p.kind}, ${p.amountMinor}, 'created', 0, ${now}, ${now}
      where (select count(*) from payments where booking_id = ${p.bookingId}) < ${MAX_INVOICES}
        and not exists (select 1 from payments where booking_id = ${p.bookingId} and created_at > ${now - INVOICE_INTERVAL_MS})`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

export async function setInvoice(db: Db, tenantId: string, id: string, invoice: { providerInvoiceId: string; pageUrl: string }): Promise<void> {
  await db.update(payments).set(invoice).where(and(eq(payments.tenantId, tenantId), eq(payments.id, id)));
}

export async function dropPayment(db: Db, tenantId: string, id: string): Promise<void> {
  await db.delete(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.id, id)));
}

/** The invoices were cancelled at the provider: they will not be paid any more. */
export async function expirePayments(db: Db, tenantId: string, ids: readonly string[], now: number): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(payments)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(payments.tenantId, tenantId), inArray(payments.id, [...ids]), inArray(payments.status, ["created", "processing"])));
}

// ---------- webhook idempotency ----------

/** false = this event was already handled (PA-05). */
export async function rememberEvent(db: Db, provider: string, eventKey: string, now: number): Promise<boolean> {
  const r = await db.insert(paymentEvents).values({ id: newId(), provider, eventKey, receivedAt: now }).onConflictDoNothing().returning({ id: paymentEvents.id }).all();
  return r.length > 0;
}

/** Handling failed midway: the provider's retry must not be taken for a repeat. */
export async function forgetEvent(db: Db, eventKey: string): Promise<void> {
  await db.delete(paymentEvents).where(eq(paymentEvents.eventKey, eventKey));
}

// ---------- status changes ----------

/** A change that concerns only the payment. false = its status is no longer `from`. */
export async function movePayment(
  db: Db,
  tenantId: string,
  p: Pick<Payment, "id" | "status">,
  set: { status: PaymentStatus; providerModifiedAt?: number; refundedMinor?: number; refundStatus?: "done" },
  now: number,
): Promise<boolean> {
  const r = await db
    .update(payments)
    .set({ ...set, updatedAt: now })
    .where(and(eq(payments.tenantId, tenantId), eq(payments.id, p.id), eq(payments.status, p.status)))
    .returning({ id: payments.id })
    .all();
  return r.length > 0;
}

/**
 * The invoice is paid. ONE batch, so money and booking never disagree:
 * 1. the payment becomes `success` (only from the status we saw);
 * 2. the booking is confirmed if its time is still held, or — a late payment (E5) — if the time is still free;
 *    (and if it is not, the booking is released);
 * 3. a booking that meanwhile became «pay at the salon» is prepaid after all;
 * 4. money that confirmed nothing (time taken, booking cancelled, paid twice) is marked for a refund;
 * 5. reminders are planned (a released booking had lost them) and the expiry is called off.
 */
export async function applySuccess(
  db: Db,
  tenantId: string,
  p: Payment,
  booking: Booking,
  opts: { now: number; providerModifiedAt: number; bufferMin: number; confirmAs: "confirmed" | "pending_approval"; jobs: readonly PlannedJob[] },
): Promise<boolean> {
  const { now } = opts;
  const bufferMs = opts.bufferMin * MINUTE_MS;
  const paidNow = sql`exists (select 1 from payments where tenant_id = ${tenantId} and id = ${p.id} and status = 'success' and refund_status is null)`;
  const otherPaid = sql`exists (select 1 from payments where tenant_id = ${tenantId} and booking_id = ${booking.id} and id <> ${p.id} and status = 'success' and refund_status is null)`;
  const standing = sql`exists (select 1 from bookings where id = ${booking.id} and tenant_id = ${tenantId} and status in ('confirmed', 'pending_approval', 'completed', 'no_show'))`;
  const free = sql`start_at > ${now}
    and not exists (select 1 from bookings o where o.tenant_id = ${tenantId} and o.master_id = bookings.master_id and o.id <> bookings.id
      and o.status in ('pending_payment', 'pending_approval', 'confirmed') and (o.status <> 'pending_payment' or o.hold_until > ${now})
      and o.start_at < bookings.end_at + ${bufferMs} and o.end_at + ${bufferMs} > bookings.start_at)
    and not exists (select 1 from time_off f where f.tenant_id = ${tenantId} and f.master_id = bookings.master_id
      and f.start_at < bookings.end_at and f.end_at > bookings.start_at)`;
  const results = await rawBatch(db, [
    sql`update payments set status = 'success', provider_modified_at = ${opts.providerModifiedAt}, updated_at = ${now}
      where id = ${p.id} and tenant_id = ${tenantId} and status = ${p.status}`,
    sql`update bookings set status = ${opts.confirmAs}, version = version + 1, updated_at = ${now}
      where id = ${booking.id} and tenant_id = ${tenantId} and ${paidNow}
        and ((status = 'pending_payment' and hold_until > ${now}) or (status in ('pending_payment', 'expired') and ${free}))`,
    sql`update bookings set status = 'expired', version = version + 1, updated_at = ${now}
      where id = ${booking.id} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until <= ${now} and ${paidNow}`,
    sql`update bookings set payment_mode = ${p.kind}, prepay_minor = ${p.amountMinor}, version = version + 1, updated_at = ${now}
      where id = ${booking.id} and tenant_id = ${tenantId} and payment_mode = 'onsite' and ${paidNow} and status in ('confirmed', 'pending_approval')`,
    sql`update payments set refund_status = 'requested', refund_ext_ref = ${REFUND_REF}, updated_at = ${now}
      where tenant_id = ${tenantId} and id = ${p.id} and status = 'success' and refund_status is null and (not ${standing} or ${otherPaid})`,
    sql`update scheduled_jobs set status = 'cancelled' where tenant_id = ${tenantId} and ref_id = ${booking.id} and kind = 'expire_payment' and status = 'pending' and ${standing}`,
    ...opts.jobs.map(
      (j) => sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
        select ${newId()}, ${tenantId}, ${j.kind}, ${booking.id}, ${j.runAt}, 'pending', 0 where ${standing} and ${paidNow}
        on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0 where scheduled_jobs.status = 'cancelled'`,
    ),
  ]);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/** The hold ended unpaid: the booking, its open invoices and its jobs, in one batch. false = it was paid or changed. */
export async function expireUnpaid(db: Db, tenantId: string, bookingId: string, now: number): Promise<boolean> {
  const gone = sql`exists (select 1 from bookings where id = ${bookingId} and tenant_id = ${tenantId} and status = 'expired' and updated_at = ${now})`;
  const [r] = await rawBatch(db, [
    sql`update bookings set status = 'expired', version = version + 1, updated_at = ${now}
      where id = ${bookingId} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until <= ${now}`,
    sql`update payments set status = 'expired', updated_at = ${now}
      where booking_id = ${bookingId} and tenant_id = ${tenantId} and status in ('created', 'processing') and ${gone}`,
    sql`update scheduled_jobs set status = 'cancelled'
      where ref_id = ${bookingId} and tenant_id = ${tenantId} and status = 'pending' and kind <> 'sheets_sync' and ${gone}`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

/** «Оплачу на місці» (E4): only while the time is held and nothing is paid. */
export async function switchToOnsite(db: Db, tenantId: string, bookingId: string, confirmAs: "confirmed" | "pending_approval", now: number): Promise<boolean> {
  const done = sql`exists (select 1 from bookings where id = ${bookingId} and tenant_id = ${tenantId} and status = ${confirmAs} and payment_mode = 'onsite' and updated_at = ${now})`;
  const [r] = await rawBatch(db, [
    sql`update bookings set status = ${confirmAs}, payment_mode = 'onsite', prepay_minor = 0, version = version + 1, updated_at = ${now}
      where id = ${bookingId} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until > ${now}`,
    sql`update scheduled_jobs set status = 'cancelled' where ref_id = ${bookingId} and tenant_id = ${tenantId} and kind = 'expire_payment' and status = 'pending' and ${done}`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

/** The bank page could not be opened: a booking nobody has seen yet is removed, its time is free again (R7). */
export async function dropUnpaidBooking(db: Db, tenantId: string, bookingId: string): Promise<void> {
  const mine = sql`exists (select 1 from bookings where id = ${bookingId} and tenant_id = ${tenantId} and status = 'pending_payment')`;
  await rawBatch(db, [
    sql`delete from payments where tenant_id = ${tenantId} and booking_id = ${bookingId} and ${mine}`,
    sql`delete from booking_items where booking_id = ${bookingId} and ${mine}`,
    sql`delete from scheduled_jobs where tenant_id = ${tenantId} and ref_id = ${bookingId} and ${mine}`,
    sql`delete from bookings where id = ${bookingId} and tenant_id = ${tenantId} and status = 'pending_payment'`,
  ]);
}

// ---------- refunds ----------

/** Statement for a booking's cancel batch: its paid money goes back. `refund_status is null` = once only (PA-09). */
export const requestRefund = (tenantId: string, bookingId: string, guard: ReturnType<typeof sql>, now: number) =>
  sql`update payments set refund_status = 'requested', refund_ext_ref = ${REFUND_REF}, updated_at = ${now}
    where tenant_id = ${tenantId} and booking_id = ${bookingId} and status = 'success' and refund_status is null and ${guard}`;

/** Result of a refund call or of its check. Only from `requested` / `processing`: never twice. */
export async function setRefund(
  db: Db,
  tenantId: string,
  p: Pick<Payment, "id">,
  to: { refundStatus: "processing" | "failed" } | { refundStatus: "done"; refundedMinor: number },
  now: number,
): Promise<boolean> {
  const r = await db
    .update(payments)
    .set({ ...to, ...(to.refundStatus === "done" ? { status: "reversed" as const } : {}), updatedAt: now })
    .where(and(eq(payments.tenantId, tenantId), eq(payments.id, p.id), inArray(payments.refundStatus, to.refundStatus === "processing" ? ["requested"] : ["requested", "processing"])))
    .returning({ id: payments.id })
    .all();
  return r.length > 0;
}

/** A refund that got no answer is sent again under the next number. false = someone else has just taken it. */
export async function retakeRefund(db: Db, tenantId: string, p: Payment, extRef: string, now: number): Promise<boolean> {
  const r = await db
    .update(payments)
    .set({ refundExtRef: extRef, updatedAt: now })
    .where(and(eq(payments.tenantId, tenantId), eq(payments.id, p.id), eq(payments.refundStatus, "requested"), eq(payments.updatedAt, p.updatedAt)))
    .returning({ id: payments.id })
    .all();
  return r.length > 0;
}

// ---------- reconciliation ----------

/** Takes the right to ask the provider about this payment now; false = asked less than `everyMs` ago. */
export async function claimCheck(db: Db, tenantId: string, p: Pick<Payment, "id">, everyMs: number, now: number): Promise<boolean> {
  const r = await db
    .update(payments)
    .set({ lastCheckedAt: now })
    .where(and(eq(payments.tenantId, tenantId), eq(payments.id, p.id), sql`(${payments.lastCheckedAt} is null or ${payments.lastCheckedAt} <= ${now - everyMs})`))
    .returning({ id: payments.id })
    .all();
  return r.length > 0;
}

/** Asked a minute after the last time; the longer nothing changes, the rarer. */
const DUE = (now: number) => sql`(${payments.lastCheckedAt} is null or ${payments.lastCheckedAt} <= ${now} - max(${MINUTE_MS}, (${now} - ${payments.updatedAt}) / 10))`;

/** Invoices without news for 2 minutes (across salons: the cron). */
export async function staleInvoices(db: Db, now: number, limit: number): Promise<Payment[]> {
  return db
    .select()
    .from(payments)
    .where(and(inArray(payments.status, ["created", "processing"]), sql`${payments.createdAt} <= ${now - 2 * MINUTE_MS}`, sql`${payments.providerInvoiceId} is not null`, DUE(now)))
    .orderBy(payments.createdAt)
    .limit(limit)
    .all();
}

/** Refunds on their way, and those whose request may have been lost with the Worker (requested 2 minutes ago). */
export async function openRefunds(db: Db, now: number, limit: number): Promise<Payment[]> {
  return db
    .select()
    .from(payments)
    .where(
      and(
        sql.raw("refund_status in ('requested', 'processing')"), // word for word as in the partial index
        sql`(${payments.refundStatus} = 'processing' or ${payments.updatedAt} <= ${now - 2 * MINUTE_MS})`,
        DUE(now),
      ),
    )
    .orderBy(payments.updatedAt)
    .limit(limit)
    .all();
}
