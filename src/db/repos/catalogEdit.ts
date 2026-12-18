// Catalog edits (A-05, A-06, A-07). The caller first makes sure the catalog is in D1 (DataSource.ensureCatalogInDb):
// a demo salon lives in preset code until its first edit (DM-05).
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { ServicePaymentMode } from "../../../shared/types";
import { newId } from "../../core/ids";
import type { WeekRange } from "../../core/hours";
import { chunk, rawBatch, rowsPerInsert, valuesList } from "../batch";
import type { Db } from "../client";
import { masters, serviceCategories, services } from "../schema";

export interface CategoryInput {
  nameUk: string;
  nameEn: string;
  icon: string;
}

export interface ServiceInput {
  categoryId: string;
  nameUk: string;
  nameEn: string;
  priceMinor: number;
  durationMin: number;
  paymentMode: ServicePaymentMode;
  icon: string;
  visible: boolean;
}

export interface MasterInput {
  name: string;
  titleUk: string;
  titleEn: string;
  serviceIds: readonly string[];
  visible: boolean;
}

export async function insertCategory(db: Db, tenantId: string, v: CategoryInput, sort: number): Promise<string> {
  const id = newId();
  await db.insert(serviceCategories).values({ id, tenantId, ...v, sort });
  return id;
}

export async function updateCategory(db: Db, tenantId: string, id: string, v: CategoryInput): Promise<void> {
  await db.update(serviceCategories).set(v).where(and(eq(serviceCategories.tenantId, tenantId), eq(serviceCategories.id, id)));
}

/** Only an empty category goes away (the caller checks). */
export async function removeCategory(db: Db, tenantId: string, id: string): Promise<void> {
  await db.delete(serviceCategories).where(and(eq(serviceCategories.tenantId, tenantId), eq(serviceCategories.id, id)));
}

export async function insertService(db: Db, tenantId: string, v: ServiceInput, sort: number): Promise<string> {
  const id = newId();
  await db.insert(services).values({ id, tenantId, ...v, sort, deletedAt: null });
  return id;
}

export async function updateService(db: Db, tenantId: string, id: string, v: ServiceInput): Promise<void> {
  await db.update(services).set(v).where(and(eq(services.tenantId, tenantId), eq(services.id, id), isNull(services.deletedAt)));
}

export async function softDeleteService(db: Db, tenantId: string, id: string, now: number): Promise<void> {
  await db.update(services).set({ deletedAt: now, visible: false }).where(and(eq(services.tenantId, tenantId), eq(services.id, id)));
}

const linkInserts = (masterId: string, serviceIds: readonly string[]): SQL[] =>
  chunk(
    serviceIds.map((s) => [masterId, s]),
    rowsPerInsert(2),
  ).map((part) => sql`insert into master_services (master_id, service_id) values ${valuesList(part)}`);

export async function insertMaster(db: Db, tenantId: string, v: MasterInput, locationId: string, sort: number): Promise<string> {
  const id = newId();
  await rawBatch(db, [
    sql`insert into masters (id, tenant_id, location_id, name, title_uk, title_en, photo, sort, visible, deleted_at)
      values (${id}, ${tenantId}, ${locationId}, ${v.name}, ${v.titleUk}, ${v.titleEn}, null, ${sort}, ${v.visible ? 1 : 0}, null)`,
    ...linkInserts(id, v.serviceIds),
  ]);
  return id;
}

/** `before` = the master's current services: only the difference is written (D1 write budget). */
export async function updateMaster(db: Db, tenantId: string, id: string, v: MasterInput, before: readonly string[]): Promise<void> {
  const removed = before.filter((s) => !v.serviceIds.includes(s));
  const added = v.serviceIds.filter((s) => !before.includes(s));
  const statements = [
    sql`update masters set name = ${v.name}, title_uk = ${v.titleUk}, title_en = ${v.titleEn}, visible = ${v.visible ? 1 : 0}
      where tenant_id = ${tenantId} and id = ${id} and deleted_at is null`,
  ];
  if (removed.length > 0) {
    statements.push(sql`delete from master_services where master_id = ${id} and service_id in (select value from json_each(${JSON.stringify(removed)}))`);
  }
  // "or ignore": two admins may add the same service at once.
  statements.push(
    ...chunk(
      added.map((s) => [id, s]),
      rowsPerInsert(2),
    ).map((part) => sql`insert or ignore into master_services (master_id, service_id) values ${valuesList(part)}`),
  );
  await rawBatch(db, statements);
}

/** `photo`: "tg:<file_id>" or null. Returns the master's name, null when there is no such master. */
export async function setMasterPhoto(db: Db, tenantId: string, id: string, photo: string | null): Promise<string | null> {
  const row = await db
    .update(masters)
    .set({ photo })
    .where(and(eq(masters.tenantId, tenantId), eq(masters.id, id), isNull(masters.deletedAt)))
    .returning({ name: masters.name })
    .get();
  return row?.name ?? null;
}

/** Is this the photo of one of the salon's masters, hidden ones included? */
export async function hasMasterPhoto(db: Db, tenantId: string, photo: string): Promise<boolean> {
  const row = await db
    .select({ id: masters.id })
    .from(masters)
    .where(and(eq(masters.tenantId, tenantId), eq(masters.photo, photo), isNull(masters.deletedAt)))
    .limit(1)
    .get();
  return row !== undefined;
}

/** Soft delete; whoever had access as this master loses it, unused invites stop working. */
export async function softDeleteMaster(db: Db, tenantId: string, id: string, now: number): Promise<void> {
  await rawBatch(db, [
    sql`update masters set deleted_at = ${now}, visible = 0 where tenant_id = ${tenantId} and id = ${id}`,
    sql`delete from memberships where tenant_id = ${tenantId} and role = 'master' and master_id = ${id}`,
    sql`delete from invites where tenant_id = ${tenantId} and role = 'master' and master_id = ${id} and used_at is null`,
  ]);
}

/** New order: `sort` = position in `ids`. Rows already in place are not written. */
export async function reorder(db: Db, tenantId: string, table: "services" | "masters" | "service_categories", ids: readonly string[]): Promise<void> {
  const list = JSON.stringify(ids);
  const position = sql`(select j.key from json_each(${list}) j where j.value = ${sql.raw(table)}.id)`;
  await rawBatch(db, [
    sql`update ${sql.raw(table)} set sort = ${position}
      where tenant_id = ${tenantId} and id in (select value from json_each(${list})) and sort <> ${position}`,
  ]);
}

/** Replaces one master's whole week in one batch. */
export async function replaceWeek(db: Db, tenantId: string, masterId: string, week: { hours: readonly WeekRange[]; breaks: readonly WeekRange[] }): Promise<void> {
  const rows = (table: string, list: readonly WeekRange[]) =>
    chunk(
      list.map((r) => [newId(), tenantId, masterId, r.weekday, r.startMin, r.endMin]),
      rowsPerInsert(6),
    ).map((part) => sql`insert into ${sql.raw(table)} (id, tenant_id, master_id, weekday, start_min, end_min) values ${valuesList(part)}`);
  await rawBatch(db, [
    sql`delete from working_hours where tenant_id = ${tenantId} and master_id = ${masterId}`,
    sql`delete from breaks where tenant_id = ${tenantId} and master_id = ${masterId}`,
    ...rows("working_hours", week.hours),
    ...rows("breaks", week.breaks),
  ]);
}
