// scheduled_jobs of a tenant. Planning a booking's jobs happens inside createBooking's batch (repos/bookings.ts);
// claiming due jobs across tenants belongs to the scheduler (stage 9).
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { JobKind } from "../../../shared/types";
import { newId } from "../../core/ids";
import { chunk, inIds, rowsPerInsert, valuesList } from "../batch";
import type { Db } from "../client";
import { scheduledJobs, type ScheduledJob } from "../schema";

export interface PlannedJob {
  kind: JobKind;
  runAt: number;
}

const JOB_COLUMNS = 7; // id, tenant_id, kind, ref_id, run_at, status, attempts

/**
 * Statements that insert `jobs` for `refId` only if `guard` holds (e.g. "the booking was inserted").
 * Duplicates (same kind + ref) are skipped thanks to the unique index.
 */
export function guardedJobInserts(tenantId: string, refId: string, jobs: readonly PlannedJob[], guard: SQL, guardParams: number): SQL[] {
  const rows = jobs.map((j) => [newId(), tenantId, j.kind, refId, j.runAt, "pending", 0]);
  return chunk(rows, rowsPerInsert(JOB_COLUMNS, guardParams)).map(
    (part) =>
      sql`insert or ignore into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts) select * from (values ${valuesList(part)}) where ${guard}`,
  );
}

/** Statement: cancels the still-pending jobs of these refs (booking cancelled / moved). */
export function cancelPendingJobs(db: Db, tenantId: string, refIds: readonly string[]) {
  return db
    .update(scheduledJobs)
    .set({ status: "cancelled" })
    .where(and(eq(scheduledJobs.tenantId, tenantId), eq(scheduledJobs.status, "pending"), inIds(scheduledJobs.refId, refIds)));
}

/** Statement: moves a pending job to a new time (booking rescheduled). */
export function rescheduleJob(db: Db, tenantId: string, kind: JobKind, refId: string, runAt: number) {
  return db
    .update(scheduledJobs)
    .set({ runAt, status: "pending", attempts: 0 })
    .where(and(eq(scheduledJobs.tenantId, tenantId), eq(scheduledJobs.kind, kind), eq(scheduledJobs.refId, refId)));
}

export async function jobsForRef(db: Db, tenantId: string, refId: string): Promise<ScheduledJob[]> {
  return db.select().from(scheduledJobs).where(and(eq(scheduledJobs.tenantId, tenantId), eq(scheduledJobs.refId, refId))).all();
}

/** Plans the job for right now; an existing one (done, failed, waiting for a retry) starts again. */
export async function planJobNow(db: Db, tenantId: string, kind: JobKind, refId: string, now: number): Promise<void> {
  await db
    .insert(scheduledJobs)
    .values({ id: newId(), tenantId, kind, refId, runAt: now, status: "pending", attempts: 0 })
    .onConflictDoUpdate({ target: [scheduledJobs.kind, scheduledJobs.refId], set: { runAt: now, status: "pending", attempts: 0 } });
}

/** Jobs of this kind whose last try failed. */
export async function failingJobs(db: Db, tenantId: string, kind: JobKind): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(scheduledJobs)
    .where(
      and(
        eq(scheduledJobs.tenantId, tenantId),
        eq(scheduledJobs.kind, kind),
        sql`${scheduledJobs.status} in ('pending', 'failed') and ${scheduledJobs.attempts} > 0`,
      ),
    )
    .get();
  return row?.n ?? 0;
}
