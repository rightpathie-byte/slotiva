// The job queue across all salons (06-architecture §8.3). Kinds: `sheets_sync`, `expire_payment`; the rest join in stage 9.
// A due job is LEASED: run_at moves LEASE_MS ahead while the job stays pending. If the Worker dies midway the job
// simply comes due again; if the booking changes meanwhile, run_at no longer equals the lease and the job runs again.
import { and, eq, inArray, sql } from "drizzle-orm";
import type { JobKind } from "../../shared/types";
import { MINUTE_MS } from "../core/time";
import { inIds } from "../db/batch";
import type { Db } from "../db/client";
import { scheduledJobs, type ScheduledJob } from "../db/schema";

/** Free plan: 50 subrequests per run. */
export const MAX_JOBS = 16;
export const LEASE_MS = 5 * MINUTE_MS;

export async function leaseJobs(db: Db, kind: JobKind, now: number, limit = MAX_JOBS): Promise<ScheduledJob[]> {
  return db
    .update(scheduledJobs)
    .set({ runAt: now + LEASE_MS })
    .where(
      and(
        eq(scheduledJobs.status, "pending"),
        sql`${scheduledJobs.id} in (select id from scheduled_jobs where status = 'pending' and run_at <= ${now} and kind = ${kind} order by run_at limit ${limit})`,
      ),
    )
    .returning()
    .all();
}

const leased = (ids: readonly string[], now: number) =>
  and(inIds(scheduledJobs.id, ids), eq(scheduledJobs.status, "pending"), eq(scheduledJobs.runAt, now + LEASE_MS));

export async function finishJobs(db: Db, ids: readonly string[], now: number): Promise<void> {
  if (ids.length > 0) await db.update(scheduledJobs).set({ status: "done", attempts: 0 }).where(leased(ids, now));
}

export async function retryJob(db: Db, job: ScheduledJob, now: number, next: { runAt: number } | "give-up"): Promise<void> {
  await db
    .update(scheduledJobs)
    .set({ attempts: job.attempts + 1, ...(next === "give-up" ? { status: "failed" as const } : { runAt: next.runAt }) })
    .where(leased([job.id], now));
}

/** Jobs that were given up start again: the export works once more (or the salon connected a spreadsheet). */
export async function reviveJobs(db: Db, kind: JobKind, tenantIds: readonly string[], now: number): Promise<void> {
  if (tenantIds.length === 0) return;
  await db
    .update(scheduledJobs)
    .set({ status: "pending", attempts: 0, runAt: now })
    .where(and(eq(scheduledJobs.status, "failed"), eq(scheduledJobs.kind, kind), inArray(scheduledJobs.tenantId, [...tenantIds])));
}
