// Message jobs of the queue: reminders, review requests, masters' digests (06-architecture §8.3).
// Exactly once (JB-05): right before sending, the job is claimed — pending → done — and the message goes out only if
// this run changed the row. Telegram refused for now (429, 5xx) → the job goes back; blocked → done, no retries (JB-06).
// The connection broke midway → the message may have arrived, so it is not sent again.
import type { InlineKeyboard } from "grammy";
import { botApi } from "../bot/notify";
import { sendMessage } from "../bot/send";
import { logError } from "../core/log";
import { MINUTE_MS } from "../core/time";
import type { Db } from "../db/client";
import type { ScheduledJob } from "../db/schema";
import type { Env } from "../env";
import { fits, type Counter } from "./budget";
import { digestMessage, loadDigests } from "./jobs/digest";
import { reminderMessage } from "./jobs/reminder";
import { reviewMessage } from "./jobs/review";
import { loadVisits } from "./load";
import { claimJob, dueJobs, finishPending, MAX_JOBS, postpone, putBack } from "./queue";

export interface Message {
  tgId: number;
  text: string;
  kb?: InlineKeyboard;
}
/** null = nothing to send, the job is over. */
export type Prepared = Message | null | { later: number };

export interface SendCtx {
  env: Env;
  db: Db;
  now: number;
}

/** Claim, send, and what a failed send writes (one wait and second try included). */
const SEND_COST = 4;
/** The same plus the master's schedule (demo: with the admin's changes to the made-up visits). */
const DIGEST_COST = SEND_COST + 2;
/** Reading the due jobs and the visits, masters and salons behind them (+2: visits to several masters); closing the skipped ones. */
const LOAD_COST = 8;
const MAX_TRIES = 5;

export async function runMessages(ctx: SendCtx, counter: Counter): Promise<void> {
  if (!fits(counter, LOAD_COST + DIGEST_COST)) return;
  const { db, now } = ctx;
  const jobs = await dueJobs(db, ["reminder24", "reminder2", "review", "digest"], now, MAX_JOBS);
  if (jobs.length === 0) return;
  const visits = await loadVisits(db, jobs.filter((j) => j.kind !== "digest").map((j) => j.refId));
  const digests = await loadDigests(db, jobs.filter((j) => j.kind === "digest"));

  const ready: { job: ScheduledJob; cost: number; prepare: () => Promise<Prepared> }[] = [];
  const over: ScheduledJob[] = [];
  for (const job of jobs) {
    if (job.kind === "digest") {
      const d = digests.get(job.id);
      if (d) ready.push({ job, cost: DIGEST_COST, prepare: () => digestMessage(ctx, job, d) });
      else over.push(job);
      continue;
    }
    const v = visits.get(job.refId);
    const p = !v ? null : job.kind === "review" ? reviewMessage(job, v, now) : reminderMessage(ctx.env, job.kind as "reminder24" | "reminder2", v, now);
    if (p === null) over.push(job);
    else if ("later" in p) ready.push({ job, cost: 1, prepare: async () => p });
    else ready.push({ job, cost: SEND_COST, prepare: async () => p });
  }
  if (over.length > 0) await finishPending(db, over);

  for (const { job, cost, prepare } of ready) {
    if (!fits(counter, cost)) return; // the rest waits a minute
    try {
      await deliver(ctx, counter, job, await prepare());
    } catch (e) {
      logError("cron", e, { kind: job.kind, jobId: job.id }); // one broken job does not stop the others
    }
  }
}

async function deliver(ctx: SendCtx, counter: Counter, job: ScheduledJob, p: Prepared): Promise<void> {
  const { db, env, now } = ctx;
  if (p && "later" in p) return postpone(db, job, p.later);
  if (!(await claimJob(db, job)) || !p) return;
  counter.n++;
  const res = await sendMessage({ api: botApi(env), db }, p.tgId, p.text, p.kb ? { reply_markup: p.kb } : {});
  if (res.ok || (res.reason !== "rate_limited" && res.reason !== "unavailable")) return;
  const waitMs = res.reason === "rate_limited" ? res.retryAfterS * 1000 : MINUTE_MS;
  await putBack(db, job, job.attempts + 1 >= MAX_TRIES ? "give-up" : { runAt: now + waitMs });
}
