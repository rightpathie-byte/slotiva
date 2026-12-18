// What this minute has to do, asked in ONE cheap query. Most minutes have nothing, and the free plan gives the cron
// 10 ms of CPU: building every query and loading the time zone data in a fresh isolate alone takes more (decision 125).
// It may only say «yes» too often, never «no» wrongly: each job checks its own conditions again.
import type { JobKind } from "../../shared/types";
import { COMPLETE_AFTER_MS } from "../core/reminders";
import { MINUTE_MS } from "../core/time";
import { IDLE_MS } from "./jobs/demoCleanup";

export interface Due {
  kinds: ReadonlySet<JobKind>;
  invoices: boolean;
  refunds: boolean;
  unanswered: boolean;
  finished: boolean;
  /** Demo: sandboxes nobody opened for days. */
  idle: boolean;
  /** When the developer's report was last sent. */
  reportedAt: number | null;
}

/** The conditions of the partial indexes are word for word as in db/schema.ts, or SQLite would read whole tables. `indexed by`:
 * by itself it walks through every confirmed booking. */
const QUERY = `select
  (select group_concat(distinct kind) from scheduled_jobs where status = 'pending' and run_at <= ?1) as kinds,
  exists (select 1 from payments where status in ('created', 'processing') and created_at <= ?2) as invoices,
  exists (select 1 from payments where refund_status in ('requested', 'processing')) as refunds,
  exists (select 1 from bookings where status = 'pending_approval' and start_at <= ?1) as unanswered,
  exists (select 1 from bookings indexed by bookings_confirmed_end_idx where status = 'confirmed' and end_at <= ?3) as finished,
  exists (select 1 from tenants where mode = 'demo' and last_active_at < ?4) as idle,
  (select max(reported_at) from daily_stats) as reportedAt`;

export async function whatIsDue(d1: D1Database, now: number): Promise<Due> {
  const row = await d1
    .prepare(QUERY)
    .bind(now, now - 2 * MINUTE_MS, now - COMPLETE_AFTER_MS, now - IDLE_MS)
    .first<Record<"invoices" | "refunds" | "unanswered" | "finished" | "idle", number> & { kinds: string | null; reportedAt: number | null }>();
  return {
    kinds: new Set((row?.kinds?.split(",") ?? []) as JobKind[]),
    invoices: !!row?.invoices,
    refunds: !!row?.refunds,
    unanswered: !!row?.unanswered,
    finished: !!row?.finished,
    idle: !!row?.idle,
    reportedAt: row?.reportedAt ?? null,
  };
}
