// Demo: sandboxes nobody opened for 3 days are removed together with the visitor's name and phone (D-03). Every minute
// from 04:00 to 07:00 Kyiv time, a few at a time: enough for a full day's limit of new ones, and no burst of writes.
import { sql } from "drizzle-orm";
import { logError } from "../../core/log";
import { couldBe, DAY_MINUTES, MINUTE_MS, utcToLocal } from "../../core/time";
import { rawBatch } from "../../db/batch";
import type { Db } from "../../db/client";
import { deleteSandbox } from "../../db/repos/demo";
import type { Env } from "../../env";

export const IDLE_MS = 3 * DAY_MINUTES * MINUTE_MS;
/** 3 × 180 minutes = 540 a night, above MAX_SANDBOXES_PER_DAY. */
export const SANDBOXES_PER_RUN = 3;
const FROM_MIN = 4 * 60;
const TO_MIN = 7 * 60;
/** The list and one batch per sandbox. */
export const CLEANUP_COST = 1 + SANDBOXES_PER_RUN;

export const cleanupTime = (now: number, tz: string): boolean => {
  if (!couldBe(now, tz, FROM_MIN, TO_MIN)) return false;
  const { minute } = utcToLocal(now, tz);
  return minute >= FROM_MIN && minute < TO_MIN;
};

export async function runDemoCleanup(env: Pick<Env, "MODE" | "DEFAULT_TIMEZONE">, db: Db, now: number): Promise<void> {
  if (env.MODE !== "demo" || !cleanupTime(now, env.DEFAULT_TIMEZONE)) return;
  const idleBefore = now - IDLE_MS;
  const [found] = await rawBatch(db, [
    sql`select id, owner_tg_id as owner from tenants where mode = 'demo' and last_active_at < ${idleBefore} order by last_active_at limit ${SANDBOXES_PER_RUN}`,
  ]);
  for (const s of (found?.results ?? []) as { id: string; owner: number }[]) {
    try {
      await deleteSandbox(db, s.id, s.owner, idleBefore);
    } catch (e) {
      logError("cron", e, { kind: "demoCleanup" }); // one broken sandbox does not keep the others
    }
  }
}
