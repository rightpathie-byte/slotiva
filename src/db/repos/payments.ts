// Payments: invoices of a booking, the one batch that applies a provider status, refunds and the cron's queries.
// Every status change is conditional on the status we saw, so two webhooks (or a webhook and a poll) can meet safely.
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PaymentKind, PaymentStatus } from "../../../shared/types";
import { newId } from "../../core/ids";
import { MINUTE_MS } from "../../core/time";
import { rawBatch } from "../batch";
import type { Db } from "../client";
import { paymentEvents, payments, type Booking, type Payment } from "../schema";
import { ofVisit, type VisitRef } from "./bookings";
import type { PlannedJob } from "./jobs";

/** The client can still pay such an invoice (`failure`: another try on the same page). */
export const PAYABLE: readonly PaymentStatus[] = ["created", "processing", "failure"];
/** 07-payments §11. */
export const MAX_INVOICES = 5;
export const INVOICE_INTERVAL_MS = 10_000;
/** A poll from S-PAY-WAIT asks the provider at most this often per payment (PA-11). */
export const CHECK_INTERVAL_MS = 5_000;

/** The next refund of this payment: rf_<id>_1, rf_<id>_2… */
const NEXT_REF = sql.raw("'rf_' || id || '_' || (coalesce(cast(substr(refund_ext_ref, length(id) + 5) as integer), 0) + 1)");

/** A visit to several masters is paid for once: its payments hang on the first booking, whose id is the group's. */
export const payKey = (b: VisitRef): string => b.groupId ?? b.id;

/** The newest first. */
export async function paymentsOf(db: Db, tenantId: string, b: VisitRef): Promise<Payment[]> {
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.bookingId, payKey(b))))
    .orderBy(desc(payments.createdAt))
    .all();
}

export async function getPayment(db: Db, tenantId: string, id: string): Promise<Payment | null> {
  return (await db.select().from(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.id, id))).get()) ?? null;
}

/** Of this payment, neither returned nor asked to be returned. */
const keptMinor = (p: Payment) => (p.status === "success" ? p.amountMinor - Math.max(p.refundDueMinor, p.refundedMinor) : 0);

/** Money of the booking that is with the salon now; in a visit to several masters — its own share. */
export async function paidMinorOf(db: Db, tenantId: string, b: VisitRef & Pick<Booking, "prepayMinor">): Promise<number> {
  const kept = (await paymentsOf(db, tenantId, b)).reduce((n, p) => n + keptMinor(p), 0);
  return b.groupId ? Math.min(kept, b.prepayMinor) : kept;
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
 * 2. the visit is confirmed if its time is still held, or — a late payment (E5) — if the time is still free, every
 *    master's (and if it is not, the visit is released);
 * 3. a booking that meanwhile became «pay at the salon» is prepaid after all;
 * 4. money that confirmed nothing (time taken, booking cancelled, paid twice) is marked for a refund;
 * 5. reminders are planned (a released booking had lost them) and the expiry is called off.
 */
export async function applySuccess(
  db: Db,
  tenantId: string,
  p: Payment,
  /** All bookings of the visit (usually one), each with its share of the payment. */
  visit: readonly { booking: Booking; prepayMinor: number; jobs: readonly PlannedJob[] }[],
  opts: { now: number; providerModifiedAt: number; bufferMin: number; confirmAs: "confirmed" | "pending_approval" },
): Promise<boolean> {
  const { now } = opts;
  const lead = visit[0]?.booking;
  if (!lead) return false;
  const mine = (alias?: string) => ofVisit(lead, alias);
  const bufferMs = opts.bufferMin * MINUTE_MS;
  const paidNow = sql`exists (select 1 from payments where tenant_id = ${tenantId} and id = ${p.id} and status = 'success' and refund_status is null)`;
  const otherPaid = sql`exists (select 1 from payments where tenant_id = ${tenantId} and booking_id = ${payKey(lead)} and id <> ${p.id} and status = 'success' and refund_due_minor < amount_minor)`;
  const standing = sql`exists (select 1 from bookings where ${mine()} and tenant_id = ${tenantId} and status in ('confirmed', 'pending_approval', 'completed', 'no_show'))`;
  const free = sql`not exists (select 1 from bookings v where ${mine("v")} and v.tenant_id = ${tenantId} and (v.start_at <= ${now}
    or exists (select 1 from bookings o where o.tenant_id = ${tenantId} and o.master_id = v.master_id and o.id <> v.id
      and o.status in ('pending_payment', 'pending_approval', 'confirmed') and (o.status <> 'pending_payment' or o.hold_until > ${now})
      and o.start_at < v.end_at + ${bufferMs} and o.end_at + ${bufferMs} > v.start_at)
    or exists (select 1 from time_off f where f.tenant_id = ${tenantId} and f.master_id = v.master_id
      and f.start_at < v.end_at and f.end_at > v.start_at)))`;
  const results = await rawBatch(db, [
    sql`update payments set status = 'success', provider_modified_at = ${opts.providerModifiedAt}, updated_at = ${now}
      where id = ${p.id} and tenant_id = ${tenantId} and status = ${p.status}`,
    sql`update bookings set status = ${opts.confirmAs}, version = version + 1, updated_at = ${now}
      where ${mine()} and tenant_id = ${tenantId} and ${paidNow}
        and ((status = 'pending_payment' and hold_until > ${now}) or (status in ('pending_payment', 'expired') and ${free}))`,
    sql`update bookings set status = 'expired', version = version + 1, updated_at = ${now}
      where ${mine()} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until <= ${now} and ${paidNow}`,
    ...visit.map(
      (v) => sql`update bookings set payment_mode = ${p.kind}, prepay_minor = ${v.prepayMinor}, version = version + 1, updated_at = ${now}
      where id = ${v.booking.id} and tenant_id = ${tenantId} and payment_mode = 'onsite' and ${paidNow} and status in ('confirmed', 'pending_approval')`,
    ),
    sql`update payments set refund_status = 'requested', refund_due_minor = amount_minor, refund_minor = amount_minor - refunded_minor, refund_ext_ref = ${NEXT_REF}, updated_at = ${now}
      where tenant_id = ${tenantId} and id = ${p.id} and status = 'success' and refund_status is null and (not ${standing} or ${otherPaid})`,
    sql`update scheduled_jobs set status = 'cancelled' where tenant_id = ${tenantId} and ref_id = ${payKey(lead)} and kind = 'expire_payment' and status = 'pending' and ${standing}`,
    ...visit.flatMap((v) =>
      v.jobs.map(
        (j) => sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
        select ${newId()}, ${tenantId}, ${j.kind}, ${v.booking.id}, ${j.runAt}, 'pending', 0 where ${standing} and ${paidNow}
        on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0 where scheduled_jobs.status = 'cancelled'`,
      ),
    ),
  ]);
  return (results[0]?.meta.changes ?? 0) > 0;
}

/** The hold ended unpaid: the visit, its open invoices and its jobs, in one batch. false = it was paid or changed. */
export async function expireUnpaid(db: Db, tenantId: string, b: VisitRef, now: number): Promise<boolean> {
  const gone = sql`exists (select 1 from bookings where id = ${b.id} and tenant_id = ${tenantId} and status = 'expired' and updated_at = ${now})`;
  const [r] = await rawBatch(db, [
    sql`update bookings set status = 'expired', version = version + 1, updated_at = ${now}
      where ${ofVisit(b)} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until <= ${now}`,
    sql`update payments set status = 'expired', updated_at = ${now}
      where booking_id = ${payKey(b)} and tenant_id = ${tenantId} and status in ('created', 'processing') and ${gone}`,
    sql`update scheduled_jobs set status = 'cancelled'
      where ref_id in (select id from bookings where ${ofVisit(b)}) and tenant_id = ${tenantId} and status = 'pending' and kind <> 'sheets_sync' and ${gone}`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

/** «Оплачу на місці» (E4): only while the time is held and nothing is paid. */
export async function switchToOnsite(db: Db, tenantId: string, b: VisitRef, confirmAs: "confirmed" | "pending_approval", now: number): Promise<boolean> {
  const done = sql`exists (select 1 from bookings where id = ${b.id} and tenant_id = ${tenantId} and status = ${confirmAs} and payment_mode = 'onsite' and updated_at = ${now})`;
  const [r] = await rawBatch(db, [
    sql`update bookings set status = ${confirmAs}, payment_mode = 'onsite', prepay_minor = 0, version = version + 1, updated_at = ${now}
      where ${ofVisit(b)} and tenant_id = ${tenantId} and status = 'pending_payment' and hold_until > ${now}`,
    sql`update scheduled_jobs set status = 'cancelled' where ref_id = ${payKey(b)} and tenant_id = ${tenantId} and kind = 'expire_payment' and status = 'pending' and ${done}`,
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

/** The bank page could not be opened: a booking nobody has seen yet is removed, its time is free again (R7). */
export async function dropUnpaidBooking(db: Db, tenantId: string, b: VisitRef): Promise<void> {
  const mine = sql`select id from bookings where ${ofVisit(b)} and tenant_id = ${tenantId} and status = 'pending_payment'`;
  await rawBatch(db, [
    sql`delete from payments where tenant_id = ${tenantId} and booking_id in (${mine})`,
    sql`delete from booking_items where booking_id in (${mine})`,
    sql`delete from scheduled_jobs where tenant_id = ${tenantId} and ref_id in (${mine})`,
    sql`delete from bookings where ${ofVisit(b)} and tenant_id = ${tenantId} and status = 'pending_payment'`,
  ]);
}

// ---------- refunds ----------

/** A refund has been asked for and has not arrived yet (null-safe inside `case when`). */
const IN_FLIGHT = sql.raw("refund_status in ('requested', 'processing')");

/**
 * Statement for a cancel batch: `minor` of the paid money goes back — all of it, or one service's share. The debt is
 * kept as a running total (`refund_due_minor`), so nothing is returned twice (PA-09). While an earlier refund is on
 * its way only the total grows; finishRefund asks for the rest.
 */
export const requestRefund = (tenantId: string, b: VisitRef, minor: number, guard: ReturnType<typeof sql>, now: number) => {
  const due = sql`min(amount_minor, max(refund_due_minor, refunded_minor) + ${minor})`;
  return sql`update payments set refund_due_minor = ${due},
      refund_minor = case when ${IN_FLIGHT} then refund_minor else ${due} - refunded_minor end,
      refund_ext_ref = case when ${IN_FLIGHT} then refund_ext_ref else ${NEXT_REF} end,
      refund_status = case when ${IN_FLIGHT} then refund_status else 'requested' end, updated_at = ${now}
    where tenant_id = ${tenantId} and booking_id = ${payKey(b)} and status = 'success' and max(refund_due_minor, refunded_minor) < amount_minor and ${guard}`;
};

/** The sum of the refund that is on its way. */
export const refundSum = (p: Payment): number => p.refundMinor ?? p.amountMinor - p.refundedMinor;

/**
 * The refund named by `p.refundExtRef` has arrived; `refundedMinor` is the new total. If more has been asked for
 * meanwhile, the row goes back to `requested` with a new number and the caller sends it. null = already finished.
 */
export async function finishRefund(db: Db, tenantId: string, p: Payment, refundedMinor: number, now: number): Promise<Payment | null> {
  const more = sql`(refund_due_minor > ${refundedMinor} and ${refundedMinor} < amount_minor)`;
  const r = await db
    .update(payments)
    .set({
      refundedMinor,
      status: sql`case when ${refundedMinor} >= amount_minor then 'reversed' else status end`,
      refundStatus: sql`case when ${more} then 'requested' else 'done' end`,
      refundMinor: sql`case when ${more} then refund_due_minor - ${refundedMinor} else refund_minor end`,
      refundExtRef: sql`case when ${more} then ${NEXT_REF} else refund_ext_ref end`,
      updatedAt: now,
    })
    .where(
      and(
        eq(payments.tenantId, tenantId),
        eq(payments.id, p.id),
        inArray(payments.refundStatus, ["requested", "processing"]),
        p.refundExtRef === null ? isNull(payments.refundExtRef) : eq(payments.refundExtRef, p.refundExtRef),
      ),
    )
    .returning()
    .all();
  return r[0] ?? null;
}

/** The refund is on its way, or the provider refused it. Only from `requested` / `processing`: never twice. */
export async function setRefund(db: Db, tenantId: string, p: Pick<Payment, "id">, refundStatus: "processing" | "failed", now: number): Promise<boolean> {
  const r = await db
    .update(payments)
    .set({ refundStatus, updatedAt: now })
    .where(and(eq(payments.tenantId, tenantId), eq(payments.id, p.id), inArray(payments.refundStatus, refundStatus === "processing" ? ["requested"] : ["requested", "processing"])))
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
