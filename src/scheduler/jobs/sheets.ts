// sheets_sync (A-10): writes changed bookings to the salon's spreadsheet. A failure never touches the booking:
// retries after 1, 5 and 30 minutes, one message to the admins after the 5th failure, then hourly for a day.
import { and, eq, sql } from "drizzle-orm";
import { botApi } from "../../bot/notify";
import { sendMessage } from "../../bot/send";
import { logError } from "../../core/log";
import { paidShare } from "../../core/pricing";
import { sheetHeader, sheetLang, sheetRow, type SheetBooking, type SheetCell } from "../../core/sheetRow";
import { MINUTE_MS } from "../../core/time";
import type { Catalog } from "../../data/types";
import { inIds } from "../../db/batch";
import { getDb, type Db } from "../../db/client";
import { staffOf } from "../../db/repos/tenants";
import { bookingItems, bookings, clients, masters, payments, scheduledJobs, tenants, type ScheduledJob, type Tenant } from "../../db/schema";
import type { Env } from "../../env";
import { serviceAccount, upsertRows } from "../../integrations/sheets";
import { presetCatalog } from "../../presets";
import { t } from "../../texts/i18n";
import { sheetOf } from "../enqueue";
import { finishJobs, leaseJobs, retryJob, reviveJobs } from "../queue";

const RETRY_MIN = [1, 5, 30, 30] as const;
/** The failure that is reported to the admins. */
export const REPORT_AFTER = 5;
const HOURLY_RETRIES = 24;

/** Minutes until the next try after `failures` failures in a row; null = give up. */
export function retryDelayMin(failures: number): number | null {
  return RETRY_MIN[failures - 1] ?? (failures < REPORT_AFTER + HOURLY_RETRIES ? 60 : null);
}

interface Loaded {
  tenant: Tenant;
  booking: SheetBooking;
}

/**
 * Bookings of the jobs, across salons, in three queries. Demo: master and service names come from the preset, not
 * from the sandbox — a visitor may have typed anything there, and the demo spreadsheet is public.
 */
async function load(db: Db, jobs: readonly ScheduledJob[]): Promise<Map<string, Loaded>> {
  const ids = jobs.map((j) => j.refId);
  // Not db.batch: D1 returns batch rows as objects, where the equal column names of joined tables (id, …) collide.
  const [rows, items, paid] = await Promise.all([
    db
      .select({ b: bookings, tenant: tenants, clientName: clients.name, clientPhone: clients.phone, masterName: masters.name })
      .from(bookings)
      .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .leftJoin(masters, and(eq(masters.id, bookings.masterId), eq(masters.tenantId, bookings.tenantId)))
      .where(inIds(bookings.id, ids))
      .all(),
    db.select().from(bookingItems).where(inIds(bookingItems.bookingId, ids)).orderBy(bookingItems.position).all(),
    db
      .select({ bookingId: bookings.id, minor: sql<number>`sum(${payments.amountMinor} - ${payments.refundedMinor})` })
      .from(bookings)
      .innerJoin(payments, sql`${payments.bookingId} = coalesce(${bookings.groupId}, ${bookings.id})`)
      .where(and(inIds(bookings.id, ids), eq(payments.status, "success")))
      .groupBy(bookings.id)
      .all(),
  ]);
  const catalogs = new Map<string, Catalog>();
  const presetOf = (tenant: Tenant): Catalog => {
    const c = catalogs.get(tenant.id) ?? presetCatalog(tenant.preset, tenant.id);
    catalogs.set(tenant.id, c);
    return c;
  };
  const out = new Map<string, Loaded>();
  for (const { b, tenant, ...r } of rows) {
    const lang = sheetLang(tenant);
    const preset = tenant.mode === "demo" ? presetOf(tenant) : null;
    const services = items
      .filter((i) => i.bookingId === b.id)
      .map((i) => {
        const s = preset ? preset.services.find((x) => x.id === i.serviceId) : i;
        return s ? (lang === "uk" ? s.nameUk : s.nameEn) : t(lang, "sheet.service");
      });
    out.set(b.id, {
      tenant,
      booking: {
        id: b.id,
        createdAt: b.createdAt,
        startAt: b.startAt,
        clientId: b.clientId,
        clientName: r.clientName,
        clientPhone: r.clientPhone,
        services,
        masterName: preset ? (preset.masters.find((m) => m.id === b.masterId)?.name ?? t(lang, "sheet.master")) : (r.masterName ?? ""),
        totalMinor: b.totalMinor,
        paidMinor: paidShare(b, Number(paid.find((p) => p.bookingId === b.id)?.minor ?? 0)),
        status: b.status,
        source: b.source,
      },
    });
  }
  return out;
}

interface Pending {
  job: ScheduledJob;
  tenant: Tenant;
  row: SheetCell[];
}

export async function runSheetsSync(env: Env, now: number): Promise<void> {
  if (!serviceAccount(env)) return;
  const db = getDb(env.DB);
  const jobs = await leaseJobs(db, "sheets_sync", now);
  if (jobs.length === 0) return;
  const loaded = await load(db, jobs);

  const bySheet = new Map<string, Pending[]>();
  const done: string[] = [];
  for (const job of jobs) {
    const l = loaded.get(job.refId);
    const sheet = l ? sheetOf(env, l.tenant) : null;
    if (!l || !sheet) {
      done.push(job.id); // the booking is gone (a removed sandbox) or the export is off
      continue;
    }
    const row = sheetRow(l.booking, l.tenant.timezone, sheetLang(l.tenant), l.tenant.mode === "demo");
    bySheet.set(sheet, [...(bySheet.get(sheet) ?? []), { job, tenant: l.tenant, row }]);
  }

  for (const [sheet, list] of bySheet) {
    const header = sheetHeader(sheetLang((list[0] as Pending).tenant));
    try {
      await upsertRows(env, now, sheet, header, list.map((x) => x.row));
      done.push(...list.map((x) => x.job.id));
      await reviveJobs(db, "sheets_sync", [...new Set(list.map((x) => x.tenant.id))], now);
    } catch (e) {
      logError("cron", e, { kind: "sheets_sync", attempt: Math.max(...list.map((x) => x.job.attempts)) + 1 });
      await onFailure(env, db, list, now);
    }
  }
  await finishJobs(db, done, now);
}

async function onFailure(env: Env, db: Db, list: readonly Pending[], now: number): Promise<void> {
  // A demo visitor can do nothing about the shared spreadsheet: for them the failure is only in the log.
  const report = new Map(list.filter((x) => x.job.attempts + 1 === REPORT_AFTER && x.tenant.mode === "production").map((x) => [x.tenant.id, x.tenant]));
  for (const id of [...report.keys()]) {
    // One message per outage, not per booking: skip if another booking of the salon was already reported.
    const told = await db
      .select({ id: scheduledJobs.id })
      .from(scheduledJobs)
      .where(
        and(
          eq(scheduledJobs.tenantId, id),
          eq(scheduledJobs.kind, "sheets_sync"),
          sql`${scheduledJobs.status} in ('pending', 'failed') and ${scheduledJobs.attempts} >= ${REPORT_AFTER}`,
        ),
      )
      .limit(1)
      .get();
    if (told) report.delete(id);
  }
  for (const { job } of list) {
    const delay = retryDelayMin(job.attempts + 1);
    await retryJob(db, job, now, delay === null ? "give-up" : { runAt: now + delay * MINUTE_MS });
  }
  for (const id of report.keys()) {
    const admins = (await staffOf(db, id)).filter((s) => s.role === "admin" && !s.botBlocked);
    for (const a of admins) await sendMessage({ api: botApi(env), db }, a.tgId, t(a.lang, "msg.adm.sheets-fail"));
  }
}
