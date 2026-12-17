// Demo sandboxes (06-architecture §5): creation under a daily limit, the reset, the removal, and the admin's changes
// to synthetic bookings ("no-show", "cancel"; DM-03).
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { DEFAULT_SETTINGS, type BookingStatus, type PresetId, type ThemeId } from "../../../shared/types";
import { presetItemId } from "../../core/ids";
import { getPreset, presetTenantFields } from "../../presets";
import { rawBatch } from "../batch";
import type { Db } from "../client";
import { demoOverrides, tenants, type NewTenant, type Tenant } from "../schema";

export async function setDemoOverride(db: Db, tenantId: string, syntheticId: string, status: BookingStatus, now: number): Promise<void> {
  await db
    .insert(demoOverrides)
    .values({ tenantId, syntheticId, status, updatedAt: now })
    .onConflictDoUpdate({ target: [demoOverrides.tenantId, demoOverrides.syntheticId], set: { status: sql`excluded.status`, updatedAt: now } });
}

/** The demo master the visitor plays (F-D1). */
const demoMasterId = (tenantId: string, preset: PresetId) => presetItemId(tenantId, "m", getPreset(preset).demoMasterKey);

/**
 * A new sandbox, its owner's roles and the day's counter — one atomic batch. Writes nothing when the day's limit is
 * reached or when a parallel first request of the same visitor was faster (the app opens with several at once), so
 * one visitor is counted once. The caller re-reads the sandbox to learn the outcome.
 */
export async function insertSandbox(db: Db, tenantId: string, row: NewTenant & { ownerTgId: number }, day: string, limit: number): Promise<void> {
  const columns = Object.entries(getTableColumns(tenants));
  const names = sql.join(columns.map(([, c]) => sql.identifier(c.name)), sql`, `);
  const values = sql.join(columns.map(([key]) => sql`${row[key as keyof NewTenant] ?? null}`), sql`, `);
  const mine = sql`exists (select 1 from tenants where id = ${tenantId})`;
  const member = (role: string, masterId: string | null) =>
    sql`insert into memberships (tenant_id, tg_id, role, master_id) select ${tenantId}, ${row.ownerTgId}, ${role}, ${masterId} where ${mine}`;
  await rawBatch(db, [
    sql`insert into tenants (${names}) select ${values}
      where coalesce((select sandboxes from daily_stats where day = ${day}), 0) < ${limit}
      on conflict do nothing`,
    member("admin", null),
    member("master", demoMasterId(tenantId, row.preset)),
    sql`insert into daily_stats (day, errors, reported_at, sandboxes) select ${day}, 0, null, 1 where ${mine}
      on conflict (day) do update set sandboxes = sandboxes + 1`,
  ]);
}

/** Everything the visitor made, children first. `when` limits every statement. */
function wipe(tenantId: string, withCatalog: boolean, when: SQL): SQL[] {
  return [
    sql`delete from demo_overrides where tenant_id = ${tenantId} and ${when}`,
    // Not the digest: deleted after 20:00, it would be planned and sent again the same evening.
    sql`delete from scheduled_jobs where kind in ('reminder24', 'reminder2', 'review', 'expire_payment', 'sheets_sync') and ref_id in (select id from bookings where tenant_id = ${tenantId}) and tenant_id = ${tenantId} and ${when}`,
    sql`delete from reviews where booking_id in (select id from bookings where tenant_id = ${tenantId}) and tenant_id = ${tenantId} and ${when}`,
    sql`delete from payments where booking_id in (select id from bookings where tenant_id = ${tenantId}) and tenant_id = ${tenantId} and ${when}`,
    sql`delete from booking_items where booking_id in (select id from bookings where tenant_id = ${tenantId}) and ${when}`,
    sql`delete from bookings where tenant_id = ${tenantId} and ${when}`,
    sql`delete from invites where tenant_id = ${tenantId} and ${when}`,
    sql`delete from time_off where tenant_id = ${tenantId} and ${when}`,
    ...(withCatalog
      ? [
          sql`delete from master_services where master_id in (select id from masters where tenant_id = ${tenantId}) and ${when}`,
          sql`delete from working_hours where tenant_id = ${tenantId} and ${when}`,
          sql`delete from breaks where tenant_id = ${tenantId} and ${when}`,
          sql`delete from masters where tenant_id = ${tenantId} and ${when}`,
          sql`delete from services where tenant_id = ${tenantId} and ${when}`,
          sql`delete from service_categories where tenant_id = ${tenantId} and ${when}`,
          sql`delete from locations where tenant_id = ${tenantId} and ${when}`,
        ]
      : []),
  ];
}

export interface ResetOptions {
  preset: PresetId;
  /** The demo day that starts now. */
  day: string;
  timezone: string;
  /** The daily reset: nothing happens if this day's reset is already done (DM-04). */
  onlyIfOlder: boolean;
}

/** The visitor's changes of this demo day (DM-08). false = over the limit, nothing is written. */
export async function countDemoChanges(db: Db, tenantId: string, weight: number, max: number): Promise<boolean> {
  const [r] = await rawBatch(db, [sql`update tenants set demo_changes = demo_changes + ${weight} where id = ${tenantId} and demo_changes + ${weight} <= ${max}`]);
  return (r?.meta.changes ?? 0) > 0;
}

/**
 * The sandbox as on the first day, in one atomic batch: bookings, catalog edits, settings and style are gone; the
 * niche may change. The visitor's own client row stays (their name), only its counters are cleared.
 * false = nothing was done: reset by a parallel request, or the catalog was copied meanwhile (`tenant` is stale).
 */
export async function resetSandbox(db: Db, tenantId: string, tenant: Pick<Tenant, "ownerTgId" | "catalogMaterialized">, o: ResetOptions): Promise<boolean> {
  const seen = tenant.catalogMaterialized;
  const when = sql`exists (select 1 from tenants where id = ${tenantId} and mode = 'demo' and catalog_materialized = ${seen}${o.onlyIfOlder ? sql` and coalesce(demo_day, '') < ${o.day}` : sql``})`;
  const f = presetTenantFields(o.preset);
  const results = await rawBatch(db, [
    ...wipe(tenantId, seen !== 0, when),
    sql`delete from clients where tenant_id = ${tenantId} and tg_id is null and ${when}`,
    sql`update clients set no_show_count = 0, late_cancel_count = 0, blocked = 0
      where tenant_id = ${tenantId} and (no_show_count > 0 or late_cancel_count > 0 or blocked = 1) and ${when}`,
    sql`update memberships set master_id = ${demoMasterId(tenantId, o.preset)}
      where tenant_id = ${tenantId} and role = 'master' and tg_id = ${tenant.ownerTgId} and master_id is not ${demoMasterId(tenantId, o.preset)} and ${when}`,
    // Last: `when` reads this row.
    sql`update tenants set preset = ${f.preset}, theme = ${f.theme}, name = ${f.name}, tagline_uk = ${f.taglineUk}, tagline_en = ${f.taglineEn},
      description_uk = ${f.descriptionUk}, description_en = ${f.descriptionEn}, address = ${f.address}, address_en = ${f.addressEn}, lat = ${f.lat}, lng = ${f.lng},
      phone = null, instagram = null, timezone = ${o.timezone}, settings = ${JSON.stringify(DEFAULT_SETTINGS)}, catalog_materialized = 0,
      demo_changes = case when coalesce(demo_day, '') < ${o.day} then 0 else demo_changes end, demo_day = ${o.day}
      where id = ${tenantId} and ${when}`,
  ]);
  return (results.at(-1)?.meta.changes ?? 0) > 0;
}

export async function setSandboxTheme(db: Db, tenantId: string, theme: ThemeId): Promise<void> {
  await rawBatch(db, [sql`update tenants set theme = ${theme} where id = ${tenantId}`]);
}

/**
 * Removes an abandoned sandbox and the visitor's personal data: their name and phone are cleared, and Telegram gives
 * the name again if they come back. `idleBefore` is checked again: the visitor may have just returned.
 */
export async function deleteSandbox(db: Db, tenantId: string, ownerTgId: number, idleBefore: number): Promise<number> {
  const when = sql`exists (select 1 from tenants where id = ${tenantId} and mode = 'demo' and last_active_at < ${idleBefore})`;
  const results = await rawBatch(db, [
    ...wipe(tenantId, true, when),
    sql`delete from scheduled_jobs where tenant_id = ${tenantId} and ${when}`,
    sql`delete from clients where tenant_id = ${tenantId} and ${when}`,
    sql`delete from memberships where tenant_id = ${tenantId} and ${when}`,
    sql`delete from bot_state where tg_id = ${ownerTgId} and ${when}`,
    sql`update users set first_name = '', last_name = null, username = null, phone = null where tg_id = ${ownerTgId} and ${when}`,
    sql`delete from tenants where id = ${tenantId} and mode = 'demo' and last_active_at < ${idleBefore}`,
  ]);
  return results.reduce((sum, r) => sum + r.meta.changes, 0);
}
