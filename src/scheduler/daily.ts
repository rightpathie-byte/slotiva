// The developer's daily report (F-D6): the error counter, the «sent» mark and yesterday's totals. The whole
// deployment, across salons: only counts leave this file, never anyone's data.
import { sql } from "drizzle-orm";
import type { TimeWindow } from "../data/types";
import { rawBatch } from "../db/batch";
import type { Db } from "../db/client";

export async function addErrors(db: Db, day: string, n: number): Promise<void> {
  await rawBatch(db, [sql`insert into daily_stats (day, errors, reported_at) values (${day}, ${n}, null) on conflict (day) do update set errors = errors + excluded.errors`]);
}

/** true = this run sends the report about `day`; false = it was sent already (JB-05). */
export async function claimReport(db: Db, day: string, now: number): Promise<boolean> {
  const [r] = await rawBatch(db, [
    sql`insert into daily_stats (day, errors, reported_at) values (${day}, 0, ${now})
      on conflict (day) do update set reported_at = excluded.reported_at where daily_stats.reported_at is null`,
  ]);
  return r?.meta.changes === 1;
}

/** Telegram did not take it: the next run tries again. */
export async function releaseReport(db: Db, day: string): Promise<void> {
  await rawBatch(db, [sql`update daily_stats set reported_at = null where day = ${day}`]);
}

export interface DayTotals {
  sandboxes: number;
  bookings: number;
  payments: number;
  paidMinor: number;
  errors: number;
}

export async function dayTotals(db: Db, day: string, w: TimeWindow): Promise<DayTotals> {
  const [r] = await rawBatch(db, [
    sql`select
      (select count(*) from tenants where mode = 'demo' and last_active_at >= ${w.from} and created_at >= ${w.from} and created_at < ${w.to}) as sandboxes,
      (select count(*) from bookings where created_at >= ${w.from} and created_at < ${w.to}) as bookings,
      (select count(*) from payments where status in ('success', 'reversed') and created_at >= ${w.from} and created_at < ${w.to}) as payments,
      (select coalesce(sum(amount_minor), 0) from payments where status in ('success', 'reversed') and created_at >= ${w.from} and created_at < ${w.to}) as paidMinor,
      (select coalesce(sum(errors), 0) from daily_stats where day = ${day}) as errors`,
  ]);
  return (r?.results as unknown as DayTotals[])[0] as DayTotals;
}
