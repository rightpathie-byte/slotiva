// «Відбувся» by itself an hour after the end (JB-10). One UPDATE; a no-show mark is never touched: only `confirmed` moves.
import { sql } from "drizzle-orm";
import { COMPLETE_AFTER_MS } from "../../core/reminders";
import { rawBatch } from "../../db/batch";
import type { Db } from "../../db/client";
import type { Env } from "../../env";
import { serviceAccount } from "../../integrations/sheets";

/** Visits per run; the rest a minute later. */
const MAX_VISITS = 50;

export async function runAutoComplete(env: Env, db: Db, now: number): Promise<void> {
  const [done] = await rawBatch(db, [
    sql`update bookings set status = 'completed', version = version + 1, updated_at = ${now}
      where status = 'confirmed' and id in (
        select id from bookings where status = 'confirmed' and end_at <= ${now - COMPLETE_AFTER_MS} order by end_at limit ${MAX_VISITS})
      returning id`,
  ]);
  const ids = (done?.results as { id: string }[] | undefined)?.map((r) => r.id) ?? [];
  if (ids.length === 0 || !serviceAccount(env)) return;
  // The spreadsheet follows every change of a booking (same rule as scheduler/enqueue.ts sheetOf).
  await rawBatch(db, [
    sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
      select lower(hex(randomblob(16))), t.id, 'sheets_sync', b.id, ${now}, 'pending', 0
      from bookings b join tenants t on t.id = b.tenant_id
      where b.id in (select value from json_each(${JSON.stringify(ids)}))
        and ((t.mode = 'demo' and ${env.DEMO_SHEET_ID ? 1 : 0} = 1) or (t.mode = 'production' and coalesce(t.sheets_id, '') <> ''))
      on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0`,
  ]);
}
