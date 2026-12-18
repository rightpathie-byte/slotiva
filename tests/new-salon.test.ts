// The customer's salon made by `npm run init-tenant` (stage 14, decision 133).
import { describe, expect, it } from "vitest";
import { PRESETS } from "../shared/constants";
import { createSalon, newSalonSchema, type NewSalon } from "../src/data/newSalon";
import { getDb } from "../src/db/client";
import { readCatalog } from "../src/db/repos/catalog";
import { staffOf } from "../src/db/repos/tenants";
import { presetCatalog } from "../src/presets";
import { bookingBody, createTestApi, kyiv, NOW, OKSANA } from "./helpers/api";
import { createTestDb } from "./helpers/d1";

const OWNER = { id: 501, first_name: "Ірина" };
const CLIENT = { id: 502, first_name: "Оля" };
const input = (over: Partial<NewSalon> = {}): NewSalon => ({
  preset: "salon", name: "Студія Вишня", address: "вул. Нова, 1, Львів", phone: "067 123 45 67", admins: [OWNER.id], lang: "uk", timezone: "Europe/Kyiv", ...over,
});

describe("IT-01: a new customer's salon", () => {
  it.each(PRESETS)("%s: services and hours of the niche, nothing that belongs to the demo salon", async (preset) => {
    const { db } = createTestDb();
    const { created, tenant } = await createSalon(db, input({ preset }), NOW);
    expect(created).toBe(true);
    expect(tenant).toMatchObject({
      mode: "production", preset, name: "Студія Вишня", address: "вул. Нова, 1, Львів", phone: "+380671234567",
      addressEn: null, lat: null, lng: null, descriptionUk: "", descriptionEn: "", ownerTgId: null, demoDay: null, catalogMaterialized: 1,
    });
    const want = presetCatalog(preset, tenant.id);
    const got = (await readCatalog(db, tenant.id))!;
    expect(got.services).toEqual(want.services);
    expect(got.hours).toEqual(want.hours);
    expect(got.masters.length).toBe(want.masters.length);
    expect(got.masters.every((m) => m.photo === null)).toBe(true); // no invented faces
    expect(got.location).toMatchObject({ name: "Студія Вишня", address: "вул. Нова, 1, Львів", lat: null, lng: null });
  });

  it("the owner is an admin who also gets notifications; a client books a visit and sees no admin screens", async () => {
    const api = createTestApi({ MODE: "production", INITIAL_ADMIN_IDS: "" });
    const db = getDb(api.env.DB);
    const { tenant } = await createSalon(db, input(), NOW);
    expect(await staffOf(db, tenant.id)).toMatchObject([{ tgId: OWNER.id, role: "admin", lang: "uk" }]);
    const settings = await api.as(OWNER)("GET", "/api/admin/settings");
    expect(settings.status).toBe(200);
    expect(settings.body.admins).toMatchObject([{ tgId: OWNER.id, name: "Ірина" }]); // the real name from Telegram
    const client = api.as(CLIENT);
    const salon = (await client("GET", "/api/salon")).body.salon;
    expect(salon.name).toBe("Студія Вишня");
    const r = await client("POST", "/api/bookings", bookingBody(tenant.id, kyiv("2026-12-15", "10:00"), { master: OKSANA(tenant.id) }));
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    expect((await client("GET", "/api/admin/settings")).status).toBe(403);
  });
});

describe("IT-02: running it again", () => {
  it("a finished salon is never changed", async () => {
    const { db } = createTestDb();
    const first = await createSalon(db, input(), NOW);
    const again = await createSalon(db, input({ name: "Інший", admins: [777], preset: "sto" }), NOW);
    expect(again).toEqual({ created: false, tenant: first.tenant });
    expect((await staffOf(db, first.tenant.id)).map((s) => s.tgId)).toEqual([OWNER.id]);
  });

  it("a run that broke halfway is finished by the next one", async () => {
    const { db, sqlite } = createTestDb();
    sqlite.exec("alter table masters rename to masters_away");
    await expect(createSalon(db, input(), NOW)).rejects.toThrow();
    sqlite.exec("alter table masters_away rename to masters");
    const { created, tenant } = await createSalon(db, input(), NOW);
    expect(created).toBe(true);
    expect((await readCatalog(db, tenant.id))!.masters.length).toBeGreaterThan(0);
    expect(sqlite.prepare("select count(*) n from tenants").get()).toEqual({ n: 1 });
  });
});

it("IT-03: wrong answers are refused", () => {
  expect(newSalonSchema.safeParse(input({ phone: "", address: "" })).success).toBe(true);
  for (const bad of [{ name: " " }, { phone: "12" }, { admins: [] }, { admins: [Number.NaN] }, { admins: [-5] }, { preset: "spa" as never }, { timezone: "Mars" as never }])
    expect(newSalonSchema.safeParse(input(bad)).success, JSON.stringify(bad)).toBe(false);
});
