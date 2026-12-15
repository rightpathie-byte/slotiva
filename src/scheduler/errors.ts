// Saves how many errors were logged, for the developer's daily report. Called after each request and cron run;
// writes nothing when there were none.
import { returnErrors, takeErrors } from "../core/log";
import { localDate } from "../core/time";
import { getDb } from "../db/client";
import { addErrors } from "./daily";
import type { Env } from "../env";

export async function saveErrors(env: Pick<Env, "DB" | "DEFAULT_TIMEZONE">, now: number): Promise<void> {
  const n = takeErrors();
  if (n === 0) return;
  try {
    await addErrors(getDb(env.DB), localDate(now, env.DEFAULT_TIMEZONE), n);
  } catch {
    returnErrors(n); // D1 is down: the next request of this isolate tries again. Logging here would never end
  }
}
