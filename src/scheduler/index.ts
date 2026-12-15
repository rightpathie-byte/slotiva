// What the every-minute cron does: payments (stage 8), then the Google Sheets export (stage 7). Reminders and the
// rest join in stage 9. One part failing does not stop the others.
import { logError } from "../core/log";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { payDeps } from "../pay/reconcile";
import { countingD1, countingProvider, fits, type Counter } from "./budget";
import { runExpirePayments, runPaymentChecks, runRefundChecks } from "./jobs/payments";
import { runSheetsSync } from "./jobs/sheets";

/** Queries and Google calls of one export run. */
const SHEETS_COST = 14;

export async function runScheduled(env: Env, now: number, counter: Counter = { n: 0 }): Promise<void> {
  const deps = payDeps(env, getDb(countingD1(env.DB, counter)), now);
  if (deps.provider) deps.provider = countingProvider(deps.provider, counter);
  const part = async (kind: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      logError("cron", e, { kind });
    }
  };
  await part("expire_payment", () => runExpirePayments(deps, counter));
  await part("payment_check", () => runPaymentChecks(deps, counter));
  await part("refund_check", () => runRefundChecks(deps, counter));
  if (fits(counter, SHEETS_COST)) await part("sheets_sync", () => runSheetsSync(env, now));
}
