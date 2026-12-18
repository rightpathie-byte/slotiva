// MSG-M-DIGEST (M-02): tomorrow's visits to every master with Telegram, at the salon's `digestTime`.
// One job row per master, ref "<tenant>:<tgId>", moved to the next evening each time — the table does not grow.
import { and, eq, sql } from "drizzle-orm";
import { DEFAULT_SETTINGS } from "../../../shared/types";
import { card, withMarker } from "../../bot/card";
import { masterOpenKeyboard } from "../../bot/keyboards";
import { digestMoment, digestWindow } from "../../core/digest";
import { formatDateFull, formatTime, servicesShort } from "../../core/format";
import { pluralForm } from "../../core/plural";
import { addDays, couldBe, dayRangeUtc, hm, HOUR_MS, localDate, MINUTE_MS } from "../../core/time";
import { dataSourceFor } from "../../data/source";
import { inIds, rawBatch } from "../../db/batch";
import type { Db } from "../../db/client";
import { memberships, tenants, users, type ScheduledJob, type Tenant, type User } from "../../db/schema";
import { t } from "../../texts/i18n";
import type { Prepared, SendCtx } from "../messages";

/** The planning reads every salon, so it runs every 5 minutes, a little ahead of time. */
const PLAN_EVERY_MIN = 5;
/** Demo: only visitors who opened the app lately, or every sandbox would get a message every evening. */
const DEMO_ACTIVE_MS = 24 * HOUR_MS;
/** Telegram's limit is 4096 characters. */
const MAX_TEXT = 3700;

const DIGEST_TIME = sql`coalesce(json_extract(t.settings, '$.digestTime'), ${DEFAULT_SETTINGS.digestTime})`;
const wanted = (now: number) => sql`(t.mode = 'production' or (t.mode = 'demo' and t.last_active_at >= ${now - DEMO_ACTIVE_MS}))`;

/** A cheap «surely not now», before the zone's own clock is asked. */
const digestNear = (now: number, tz: string, at: string) => {
  const { from, to } = digestWindow(hm(at));
  return couldBe(now, tz, from, to);
};

/** true = some digests are planned now, perhaps already due. */
export async function planDigests(db: Db, now: number): Promise<boolean> {
  if (Math.floor(now / MINUTE_MS) % PLAN_EVERY_MIN !== 0) return false;
  const [groups] = await rawBatch(db, [sql`select distinct t.timezone as tz, ${DIGEST_TIME} as at from tenants t where ${wanted(now)}`]);
  const statements = ((groups?.results ?? []) as { tz: string; at: string }[]).flatMap(({ tz, at }) => {
    const moment = digestNear(now, tz, at) ? digestMoment(now, tz, at) : null;
    if (moment === null) return [];
    return [
      sql`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts)
        select lower(hex(randomblob(16))), t.id, 'digest', t.id || ':' || m.tg_id, ${moment}, 'pending', 0
        from tenants t
        join memberships m on m.tenant_id = t.id and m.role = 'master' and m.master_id is not null
        join users u on u.tg_id = m.tg_id and u.bot_blocked = 0
        where t.timezone = ${tz} and ${DIGEST_TIME} = ${at} and ${wanted(now)}
        on conflict (kind, ref_id) do update set run_at = excluded.run_at, status = 'pending', attempts = 0
          where scheduled_jobs.run_at < excluded.run_at`,
    ];
  });
  if (statements.length === 0) return false;
  await rawBatch(db, statements);
  return true;
}

export interface DigestFor {
  tenant: Tenant;
  user: User;
  masterId: string;
}

/** The salon, the person and their master card behind each digest job. */
export async function loadDigests(db: Db, jobs: readonly ScheduledJob[]): Promise<Map<string, DigestFor>> {
  const out = new Map<string, DigestFor>();
  if (jobs.length === 0) return out;
  const rows = await db
    .select({ tenant: tenants, user: users, masterId: memberships.masterId })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .innerJoin(users, eq(users.tgId, memberships.tgId))
    .where(and(inIds(memberships.tenantId, [...new Set(jobs.map((j) => j.tenantId))]), eq(memberships.role, "master")))
    .all();
  const byRef = new Map(rows.map((r) => [`${r.tenant.id}:${r.user.tgId}`, r]));
  for (const job of jobs) {
    const r = byRef.get(job.refId);
    if (r?.masterId && !r.user.botBlocked) out.set(job.id, { tenant: r.tenant, user: r.user, masterId: r.masterId });
  }
  return out;
}

export async function digestMessage({ db, env, now }: SendCtx, job: ScheduledJob, d: DigestFor): Promise<Prepared> {
  const { tenant, user, masterId } = d;
  const tz = tenant.timezone;
  const evening = localDate(job.runAt, tz);
  if (localDate(now, tz) !== evening) return null; // past midnight «завтра» would be another day
  const tomorrow = dayRangeUtc(addDays(evening, 1), tz);
  const all = await dataSourceFor(db, tenant, now).bookingsForSchedule(tenant, tomorrow, masterId);
  const visits = all.filter((b) => b.status === "confirmed").sort((a, b) => a.startAt - b.startAt);

  const { lang } = user;
  const lines: string[] = [];
  let size = 0;
  for (const b of visits) {
    const line = t(lang, "msg.m.digest.line", { time: formatTime(b.startAt, tz, lang), client: b.clientName, services_short: servicesShort(b.items, lang) });
    size += line.length + 1;
    if (size > MAX_TEXT) {
      lines.push("…"); // the rest is behind the button
      break;
    }
    lines.push(line);
  }
  const text =
    visits.length === 0
      ? t(lang, "msg.m.digest.empty")
      : card(t(lang, `msg.m.digest.${pluralForm(lang, visits.length)}`, { date: formatDateFull(tomorrow.from, tz, lang), n: visits.length }), lines);
  return { tgId: user.tgId, text: withMarker(text, tenant.mode === "demo" ? t(lang, "msg.m.demo") : null), kb: masterOpenKeyboard(env, lang) };
}
