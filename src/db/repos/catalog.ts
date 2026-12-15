// Catalog in D1: read it whole, copy a preset catalog in exactly once, time off.
import { and, asc, eq, gt, isNull, lt, sql, type SQL } from "drizzle-orm";
import type { TimeOffKind } from "../../../shared/types";
import { normalizeCatalog, type Catalog, type CatalogDayRange, type TimeWindow } from "../../data/types";
import { chunk, inIds, rawBatch, rowsPerInsert, valuesList } from "../batch";
import type { Db } from "../client";
import { breaks, locations, masters, masterServices, serviceCategories, services, timeOff, workingHours } from "../schema";

/** The tenant's catalog from D1 (not-deleted items), or null when the tenant has no location yet. One round trip. */
export async function readCatalog(db: Db, tenantId: string): Promise<Catalog | null> {
  const [locs, cats, svcs, ms, links, hrs, brs] = await db.batch([
    db.select().from(locations).where(eq(locations.tenantId, tenantId)).limit(1),
    db.select().from(serviceCategories).where(eq(serviceCategories.tenantId, tenantId)).orderBy(asc(serviceCategories.sort)),
    db.select().from(services).where(and(eq(services.tenantId, tenantId), isNull(services.deletedAt))).orderBy(asc(services.sort)),
    db.select().from(masters).where(eq(masters.tenantId, tenantId)).orderBy(asc(masters.sort)) /* deleted ones too: their names */,
    // master_services has no tenant_id: reached only through the tenant's masters.
    db
      .select({ masterId: masterServices.masterId, serviceId: masterServices.serviceId })
      .from(masterServices)
      .innerJoin(masters, eq(masters.id, masterServices.masterId))
      .where(eq(masters.tenantId, tenantId)),
    db.select().from(workingHours).where(eq(workingHours.tenantId, tenantId)),
    db.select().from(breaks).where(eq(breaks.tenantId, tenantId)),
  ]);
  const loc = locs[0];
  if (!loc) return null;
  const serviceIdsOf = new Map<string, string[]>();
  for (const l of links) serviceIdsOf.set(l.masterId, [...(serviceIdsOf.get(l.masterId) ?? []), l.serviceId]);
  const day = (r: CatalogDayRange): CatalogDayRange => ({ id: r.id, masterId: r.masterId, weekday: r.weekday, startMin: r.startMin, endMin: r.endMin });
  return normalizeCatalog({
    location: { id: loc.id, name: loc.name, address: loc.address, lat: loc.lat, lng: loc.lng },
    categories: cats.map((c) => ({ id: c.id, nameUk: c.nameUk, nameEn: c.nameEn, icon: c.icon, sort: c.sort })),
    services: svcs.map((s) => ({
      id: s.id,
      categoryId: s.categoryId,
      nameUk: s.nameUk,
      nameEn: s.nameEn,
      priceMinor: s.priceMinor,
      durationMin: s.durationMin,
      paymentMode: s.paymentMode,
      icon: s.icon,
      visible: s.visible,
      sort: s.sort,
    })),
    former: ms.filter((m) => m.deletedAt !== null).map((m) => ({ id: m.id, name: m.name })),
    masters: ms.filter((m) => m.deletedAt === null).map((m) => ({
      id: m.id,
      locationId: m.locationId,
      name: m.name,
      titleUk: m.titleUk,
      titleEn: m.titleEn,
      photo: m.photo,
      sort: m.sort,
      visible: m.visible,
      serviceIds: serviceIdsOf.get(m.id) ?? [],
    })),
    hours: hrs.map(day),
    breaks: brs.map(day),
  });
}

type Cell = string | number | null;

/** `INSERT INTO table (cols) SELECT * FROM (VALUES …) WHERE <guard>`, split to stay under 100 bound params. */
function guardedInserts(table: string, columns: string[], rows: Cell[][], guard: SQL, guardParams: number): SQL[] {
  return chunk(rows, rowsPerInsert(columns.length, guardParams)).map(
    (part) => sql`insert into ${sql.raw(table)} (${sql.raw(columns.join(", "))}) select * from (values ${valuesList(part)}) where ${guard}`,
  );
}

const b = (v: boolean) => (v ? 1 : 0);

/**
 * Copies `catalog` (a preset catalog with this tenant's deterministic ids) into D1 — EXACTLY once (DM-05).
 * One atomic batch: flag 0 → 2 ("copying in this batch"), inserts guarded by flag = 2, flag 2 → 1.
 * A second or concurrent call finds the flag ≠ 0, so its inserts write nothing.
 * Returns true when this call did the copy.
 */
export async function materializeCatalog(db: Db, tenantId: string, catalog: Catalog): Promise<boolean> {
  const guard = sql`exists (select 1 from tenants where id = ${tenantId} and catalog_materialized = 2)`;
  const ins = (table: string, columns: string[], rows: Cell[][]) => guardedInserts(table, columns, rows, guard, 1);
  const dayRows = (list: CatalogDayRange[]) => list.map((r): Cell[] => [r.id, tenantId, r.masterId, r.weekday, r.startMin, r.endMin]);
  const dayCols = ["id", "tenant_id", "master_id", "weekday", "start_min", "end_min"];
  const l = catalog.location;

  const statements: SQL[] = [
    sql`update tenants set catalog_materialized = 2 where id = ${tenantId} and catalog_materialized = 0`,
    ...ins("locations", ["id", "tenant_id", "name", "address", "lat", "lng"], [[l.id, tenantId, l.name, l.address, l.lat, l.lng]]),
    ...ins(
      "service_categories",
      ["id", "tenant_id", "name_uk", "name_en", "icon", "sort"],
      catalog.categories.map((c) => [c.id, tenantId, c.nameUk, c.nameEn, c.icon, c.sort]),
    ),
    ...ins(
      "services",
      ["id", "tenant_id", "category_id", "name_uk", "name_en", "price_minor", "duration_min", "payment_mode", "icon", "visible", "sort", "deleted_at"],
      catalog.services.map((s) => [s.id, tenantId, s.categoryId, s.nameUk, s.nameEn, s.priceMinor, s.durationMin, s.paymentMode, s.icon, b(s.visible), s.sort, null]),
    ),
    ...ins(
      "masters",
      ["id", "tenant_id", "location_id", "name", "title_uk", "title_en", "photo", "sort", "visible", "deleted_at"],
      catalog.masters.map((m) => [m.id, tenantId, m.locationId, m.name, m.titleUk, m.titleEn, m.photo, m.sort, b(m.visible), null]),
    ),
    ...ins(
      "master_services",
      ["master_id", "service_id"],
      catalog.masters.flatMap((m) => m.serviceIds.map((s): Cell[] => [m.id, s])),
    ),
    ...ins("working_hours", dayCols, dayRows(catalog.hours)),
    ...ins("breaks", dayCols, dayRows(catalog.breaks)),
    sql`update tenants set catalog_materialized = 1 where id = ${tenantId} and catalog_materialized = 2`,
  ];
  const results = await rawBatch(db, statements);
  return (results[0]?.meta.changes ?? 0) > 0;
}

export interface TimeOffRow {
  id: string;
  masterId: string;
  startAt: number;
  endAt: number;
  kind: TimeOffKind;
  note: string | null;
}

/** Time off of the given masters that overlaps the window. */
export async function timeOffFor(db: Db, tenantId: string, masterIds: readonly string[], window: TimeWindow): Promise<TimeOffRow[]> {
  if (masterIds.length === 0) return [];
  return db
    .select({ id: timeOff.id, masterId: timeOff.masterId, startAt: timeOff.startAt, endAt: timeOff.endAt, kind: timeOff.kind, note: timeOff.note })
    .from(timeOff)
    .where(and(eq(timeOff.tenantId, tenantId), inIds(timeOff.masterId, masterIds), lt(timeOff.startAt, window.to), gt(timeOff.endAt, window.from)))
    .all();
}

/** Closes time of one master (A-04 "Закрити час", vacations, sick leave). */
export async function addTimeOff(
  db: Db,
  tenantId: string,
  input: { id: string; masterId: string; startAt: number; endAt: number; kind: TimeOffKind; note: string | null },
): Promise<TimeOffRow> {
  await db.insert(timeOff).values({ tenantId, ...input });
  return { id: input.id, masterId: input.masterId, startAt: input.startAt, endAt: input.endAt, kind: input.kind, note: input.note };
}

/** Opens the time again. false = no such row in this tenant. */
export async function deleteTimeOff(db: Db, tenantId: string, id: string): Promise<boolean> {
  const row = await db.delete(timeOff).where(and(eq(timeOff.tenantId, tenantId), eq(timeOff.id, id))).returning({ id: timeOff.id }).get();
  return row !== undefined;
}
