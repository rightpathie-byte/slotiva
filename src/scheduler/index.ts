// What the every-minute cron does, the most urgent first: payments, finished visits, messages (reminders, reviews,
// digests), the developer's report, the Google Sheets export. One part failing does not stop the others; what does
// not fit into the run's subrequests waits a minute.
import type { JobKind } from "../../shared/types";
import { logError } from "../core/log";
import { HOUR_MS } from "../core/time";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { payDeps } from "../pay/reconcile";
import { countingD1, countingProvider, fits, type Counter } from "./budget";
import { whatIsDue, type Due } from "./due";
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
/** Nine in the morning comes every 23 to 25 hours. After a report that was late the next ones catch up an hour a day. */
const REPORT_EVERY_MS = 23 * HOUR_MS;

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
  let due: Due;
  try {
    due = await whatIsDue(env.DB, now);
    counter.n++;
  } catch (e) {
    return logError("cron", e, { kind: "due" }); // the database does not answer: in a minute again
  }
  const has = (...kinds: JobKind[]) => kinds.some((k) => due.kinds.has(k));
  if (has("expire_payment")) await part("expire_payment", () => runExpirePayments(deps, counter));
  if (due.invoices) await part("payment_check", () => runPaymentChecks(deps, counter));
  if (due.refunds) await part("refund_check", () => runRefundChecks(deps, counter));
  if (due.unanswered) await part("unanswered", () => runUnanswered(deps, counter));
  let planned = false;
  if (fits(counter, SMALL_COST)) {
    if (due.finished) await part("autoComplete", () => runAutoComplete(env, deps.db, now));
    await part("planDigests", async () => void (planned = await planDigests(deps.db, now)));
  }
  if (planned || has("reminder24", "reminder2", "review", "digest")) await part("messages", () => runMessages({ env, db: deps.db, now }, counter));
  if (due.reportedAt === null || now - due.reportedAt >= REPORT_EVERY_MS) await part("devReport", () => runDevReport(env, deps.db, now, counter));
  // The parts above change bookings, and the spreadsheet follows in the same minute.
  const changed = has("expire_payment") || due.invoices || due.refunds || due.unanswered || due.finished;
  if ((changed || has("sheets_sync")) && fits(counter, SHEETS_COST)) await part("sheets_sync", () => runSheetsSync(env, now));
  if (due.idle && env.MODE === "demo" && fits(counter, CLEANUP_COST)) await part("demoCleanup", () => runDemoCleanup(env, deps.db, now));
}
