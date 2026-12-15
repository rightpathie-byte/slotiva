// What the every-minute cron does. Stage 7: the Google Sheets export; reminders and the rest join in stage 9.
import { logError } from "../core/log";
import type { Env } from "../env";
import { runSheetsSync } from "./jobs/sheets";

export async function runScheduled(env: Env, now: number): Promise<void> {
  try {
    await runSheetsSync(env, now);
  } catch (e) {
    logError("cron", e, { kind: "sheets_sync" });
  }
}
