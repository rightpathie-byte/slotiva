// Work that must not delay the response (notifications): Cloudflare keeps the Worker alive for it with
// waitUntil. Where there is no execution context (tests), the work is simply awaited.
import type { Context } from "hono";
import { notify, type Actor, type NotifyEvent } from "../bot/notify";
import { logError } from "../core/log";
import type { VisitRef } from "../db/repos/bookings";
import { payDeps, settleCancelled, tell } from "../pay/reconcile";
import { queueSheetSync } from "../scheduler/enqueue";
import type { AppEnv } from "./context";

export async function inBackground(c: Context, task: Promise<unknown>): Promise<void> {
  const p = task.then(
    () => undefined,
    (e: unknown) => logError("api", e, { kind: "background" }),
  );
  let ctx: ExecutionContext | null = null;
  try {
    ctx = c.executionCtx as ExecutionContext;
  } catch {
    ctx = null; // Hono throws when the request has no execution context
  }
  if (ctx) ctx.waitUntil(p);
  else await p;
}

/** Several events after one request, one after another. */
export function notifyAllLater(c: Context<AppEnv>, events: readonly NotifyEvent[], as: Actor["as"]): Promise<void> {
  const ctx = c.var.ctx;
  const send = async () => {
    for (const e of events) await notify({ env: c.env, db: ctx.db, tenant: ctx.tenant, source: ctx.source }, e, { tgId: ctx.user.tgId, as });
  };
  return inBackground(c, send());
}

/** Sends the event's notifications after the response. The actor is the current user in the given role. */
export function notifyLater(c: Context<AppEnv>, event: NotifyEvent, as: Actor["as"]): Promise<void> {
  const ctx = c.var.ctx;
  return inBackground(c, notify({ env: c.env, db: ctx.db, tenant: ctx.tenant, source: ctx.source }, event, { tgId: ctx.user.tgId, as }));
}

/** The booking changed → its spreadsheet row is written by the next cron run (A-10). */
export function syncSheetLater(c: Context<AppEnv>, ...bookingIds: string[]): Promise<void> {
  const { db, tenant, now } = c.var.ctx;
  return inBackground(c, queueSheetSync({ env: c.env, db, tenant, now }, bookingIds));
}

/** The booking was cancelled → its open invoice is closed and the paid money goes back (07-payments §8). */
export function settlePaymentLater(c: Context<AppEnv>, booking: VisitRef): Promise<void> {
  const { db, tenant, now } = c.var.ctx;
  const deps = payDeps(c.env, db, now);
  return inBackground(
    c,
    settleCancelled(deps, tenant.id, booking).then((events) => tell(deps, tenant.id, events)),
  );
}
