// What the every-minute cron does, the most urgent first: payments, finished visits, messages (reminders, reviews,
// digests), the developer's report, the Google Sheets export. One part failing does not stop the others; what does
// not fit into the run's subrequests waits a minute.
import { logError } from "../core/log";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { payDeps } from "../pay/reconcile";
import { countingD1, countingProvider, fits, type Counter } from "./budget";
import { runAutoComplete } from "./jobs/autoComplete";
import { CLEANUP_COST, runDemoCleanup } from "./jobs/demoCleanup";
import { runDevReport } from "./jobs/devReport";
import { planDigests } from "./jobs/digest";
import { runExpirePayments, runPaymentChecks, runRefundChecks } from "./jobs/payments";
import { runSheetsSync } from "./jobs/sheets";
import { runUnanswered } from "./jobs/unanswered";
import { runMessages } from "./messages";

/** The auto-status and the planning of digests. */
const SMALL_COST = 4;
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
  await part("unanswered", () => runUnanswered(deps, counter));
  if (fits(counter, SMALL_COST)) {
    await part("autoComplete", () => runAutoComplete(env, deps.db, now));
    await part("planDigests", () => planDigests(deps.db, now));
  }
  await part("messages", () => runMessages({ env, db: deps.db, now }, counter));
  await part("devReport", () => runDevReport(env, deps.db, now, counter));
  if (fits(counter, SHEETS_COST)) await part("sheets_sync", () => runSheetsSync(env, now));
  if (env.MODE === "demo" && fits(counter, CLEANUP_COST)) await part("demoCleanup", () => runDemoCleanup(env, deps.db, now));
}
