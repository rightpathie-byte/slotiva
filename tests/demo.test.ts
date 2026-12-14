// Demo data source (06-architecture §5). Stage 2: DM-05; the rest of 08-quality §2.8 comes with stage 10.
import { describe, expect, it } from "vitest";
import { DemoSource, ProductionSource, dataSourceFor } from "../src/data/source";
import { getTenant, createTenant } from "../src/db/repos/tenants";
import { masterServices, masters, services, workingHours } from "../src/db/schema";
import { presetCatalog } from "../src/presets";
import { createTestDb } from "./helpers/d1";

const NOW = Date.UTC(2026, 11, 15, 10);

async function demoTenant(preset: "salon" | "sto" = "salon") {
  const t = createTestDb();
  const tenant = await createTenant(t.db, "ten1", {
    mode: "demo",
    ownerTgId: 111,
    preset,
    timezone: "Europe/Kyiv",
    defaultLang: "uk",
    now: NOW,
    seed: 42,
    demoDay: "2026-12-15",
  });
  t.resetWritten();
  return { t, tenant };
}

describe("DemoSource", () => {
  it("serves the preset catalog with no D1 writes", async () => {
    const { t, tenant } = await demoTenant();
    const source = dataSourceFor(t.db, tenant);
    expect(source).toBeInstanceOf(DemoSource);
    expect(await source.catalog(tenant)).toEqual(presetCatalog("salon", tenant.id));
    expect(t.written.total).toBe(0);
    expect(await t.db.select().from(services).all()).toHaveLength(0);
  });

  it("DM-05: the first change copies the catalog to D1 exactly once", async () => {
    const { t, tenant } = await demoTenant();
    const source = new DemoSource(t.db);
    const preset = presetCatalog("salon", tenant.id);

    expect(await source.ensureCatalogInDb(tenant)).toBe(true);
    const afterFirst = t.written.total;
    expect(afterFirst).toBeGreaterThan(0);
    expect(await t.db.select().from(services).all()).toHaveLength(preset.services.length);
    expect(await t.db.select().from(masters).all()).toHaveLength(4);
    expect(await t.db.select().from(workingHours).all()).toHaveLength(preset.hours.length);
    expect(await t.db.select().from(masterServices).all()).toHaveLength(preset.masters.reduce((n, m) => n + m.serviceIds.length, 0));

    // Second call with the same object: nothing to do.
    expect(await source.ensureCatalogInDb(tenant)).toBe(false);
    // Even with a stale tenant row (a concurrent request read it before the copy): the batch writes nothing.
    const stale = { ...tenant, catalogMaterialized: 0 };
    expect(await source.ensureCatalogInDb(stale)).toBe(false);
    expect(t.written.total).toBe(afterFirst);
    expect(await t.db.select().from(services).all()).toHaveLength(preset.services.length);

    // The tenant row says so, and the catalog now comes from D1 — identical to the preset.
    const fresh = (await getTenant(t.db, tenant.id))!;
    expect(fresh.catalogMaterialized).toBe(1);
    expect(await source.catalog(fresh)).toEqual(preset);
  });

  it("copy budget: one-time materialization stays within the ~120-row estimate × indexes", async () => {
    const { t, tenant } = await demoTenant("sto");
    await new DemoSource(t.db).ensureCatalogInDb(tenant);
    // Not a hard product limit — a guard against the copy growing silently (06-architecture §5).
    expect(t.written.total).toBeLessThan(400);
  });

  it("ProductionSource never copies and reads D1 only", async () => {
    const { t, tenant } = await demoTenant();
    const prod = new ProductionSource(t.db);
    expect(await prod.ensureCatalogInDb(tenant)).toBe(false);
    await expect(prod.catalog(tenant)).rejects.toThrow();
  });

  it("busy time, schedule and stats work on an empty sandbox (no synthetics yet)", async () => {
    const { t, tenant } = await demoTenant();
    const source = new DemoSource(t.db);
    const window = { from: NOW, to: NOW + 86_400_000 };
    expect(await source.busyIntervals(tenant, ["ten1:m:oksana"], window, NOW)).toEqual([]);
    expect(await source.bookingsForSchedule(tenant, window)).toEqual([]);
    expect(await source.statsInputs(tenant, window)).toEqual({ bookings: [], reviews: [] });
  });
});
