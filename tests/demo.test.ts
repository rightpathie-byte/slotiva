// Demo mode (08-quality §2.8): synthetics, the sandbox's life — creation, reset, removal — and its price in D1 rows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESETS, type PresetId } from "../shared/types";
import { clock } from "../src/api/context";
import { demoDayOf } from "../src/core/demo/day";
import { generateDemoBookings, type SyntheticRequest } from "../src/core/demo/synthetic";
import { workMinutes } from "../src/core/stats";
import { addDays, dayRangeUtc, localToUtc, utcToLocal } from "../src/core/time";
import { DemoSource, ProductionSource, dataSourceFor } from "../src/data/source";
import { createSandbox, MAX_SANDBOXES_PER_DAY, refreshSandbox } from "../src/data/tenant";
import { createTenant, getTenant } from "../src/db/repos/tenants";
import { getUser, syncUser } from "../src/db/repos/users";
import { bookings, masterServices, masters, services, workingHours } from "../src/db/schema";
import { getPreset, presetCatalog } from "../src/presets";
import { runScheduled } from "../src/scheduler";
import { SUBREQUEST_BUDGET } from "../src/scheduler/budget";
import { IDLE_MS, SANDBOXES_PER_RUN } from "../src/scheduler/jobs/demoCleanup";
import { isMadeUp } from "../webapp/src/lib/booking";
import { latestOnly } from "../webapp/src/lib/latestOnly";
import { roleOf } from "../webapp/src/lib/role";
import { bookingBody, call, createTestApi, H, idemKey, MIN, NOW, OKSANA, SVC, type Caller, type TestApi } from "./helpers/api";
import { createTestDb } from "./helpers/d1";
import { installFakeMono, MONO_TOKEN, type FakeMono } from "./helpers/fakeMono";

const DAY = 24 * H;
const TZ = "Europe/Kyiv";
const GUEST = { id: 901, first_name: "Гість", language_code: "uk" };

async function demoTenant(preset: PresetId = "salon") {
  const t = createTestDb();
  const tenant = await createTenant(t.db, "ten1", { mode: "demo", ownerTgId: 111, preset, timezone: TZ, defaultLang: "uk", now: NOW, seed: 42, demoDay: "2026-12-14" });
  t.resetWritten();
  return { t, tenant };
}

const request = (over: Partial<SyntheticRequest> = {}): SyntheticRequest => ({ preset: "salon", tenantId: "ten1", seed: 42, tz: TZ, fromDate: "2026-12-14", toDate: "2026-12-20", now: NOW, ...over });

describe("Synthetic bookings", () => {
  it("DM-01: the same seed and date → the same result, whatever range is asked", () => {
    const week = generateDemoBookings(request());
    expect(week.length).toBeGreaterThan(50);
    expect(generateDemoBookings(request())).toEqual(week);
    expect(generateDemoBookings(request({ fromDate: "2026-12-16", toDate: "2026-12-16" }))).toEqual(week.filter((b) => b.id.startsWith("syn_2026-12-16_")));
    expect(new Set(week.map((b) => b.id)).size).toBe(week.length);
    expect(generateDemoBookings(request({ seed: 43 }))).not.toEqual(week);
  });

  it("DM-01: time only reveals a visit's fate, it never moves", () => {
    const plan = (now: number) => generateDemoBookings(request({ now })).map((b) => [b.id, b.startAt, b.endAt, b.clientId, b.totalMinor]);
    expect(plan(NOW + 10 * DAY)).toEqual(plan(NOW));
    for (const b of generateDemoBookings(request())) if (b.startAt > NOW) expect(b.status).toBe("confirmed");
  });

  it("DM-12: days already drawn are reused, yet every answer is its own and follows `now`", () => {
    const first = generateDemoBookings(request());
    const copy = structuredClone(first);
    for (const b of first) b.status = "expired"; // what one request does to its rows…
    expect(generateDemoBookings(request())).toEqual(copy); // …the next one never sees
    const later = generateDemoBookings(request({ now: NOW + 10 * DAY }));
    expect(later.some((b) => b.status === "completed")).toBe(true);
    expect(generateDemoBookings(request())).toEqual(copy);
    // Another salon with the same seed gets its own ids; a long range pushes the first days out and changes nothing.
    expect(generateDemoBookings(request({ tenantId: "ten2" }))[0]!.masterId).toMatch(/^ten2:/);
    generateDemoBookings(request({ fromDate: "2027-01-01", toDate: "2027-12-31" }));
    expect(generateDemoBookings(request())).toEqual(copy);
  });

  it.each(PRESETS)("DM-02: %s — 50–70% of the working time, inside the hours, no overlaps", (preset) => {
    const catalog = presetCatalog(preset, "ten1");
    for (const seed of [1, 7, 42, 2_000_000_000]) {
      // All of it ahead: cancelled visits of the past do not hold time.
      const list = generateDemoBookings(request({ preset, seed, fromDate: "2026-12-14", toDate: "2027-01-10" }));
      let busy = 0;
      let work = 0;
      for (const m of catalog.masters) {
        const mine = list.filter((b) => b.masterId === m.id).sort((a, b) => a.startAt - b.startAt);
        work += workMinutes(m.id, "2026-12-14", "2027-01-10", TZ, { hours: catalog.hours, breaks: catalog.breaks, timeOff: [] });
        mine.forEach((b, i) => {
          busy += (b.endAt - b.startAt) / MIN;
          if (i > 0) expect(b.startAt).toBeGreaterThanOrEqual(mine[i - 1]!.endAt);
          const from = utcToLocal(b.startAt, TZ);
          const end = from.minute + (b.endAt - b.startAt) / MIN;
          expect(catalog.hours.some((h) => h.masterId === m.id && h.weekday === from.weekday && h.startMin <= from.minute && end <= h.endMin)).toBe(true);
          expect(catalog.breaks.some((x) => x.masterId === m.id && x.weekday === from.weekday && x.startMin < end && from.minute < x.endMin)).toBe(false);
          expect(m.serviceIds).toContain(b.services[0]!.id);
        });
      }
      expect(busy / work).toBeGreaterThan(0.5);
      expect(busy / work).toBeLessThan(0.7);
    }
  });

  it("DM-02: days when the clock changes", () => {
    for (const date of ["2026-03-29", "2026-10-25"]) {
      const list = generateDemoBookings(request({ preset: "sto", fromDate: date, toDate: date }));
      for (const b of list) {
        const local = utcToLocal(b.startAt, TZ);
        expect(local.date).toBe(date);
        expect(local.minute).toBeGreaterThanOrEqual(9 * 60);
        expect(b.startAt).toBe(localToUtc(date, local.minute, TZ));
      }
    }
  });

  it("the last 30 days: statuses near 85 / 8 / 7, 20+ reviews, Ukrainian names", () => {
    const list = generateDemoBookings(request({ fromDate: "2026-11-13", toDate: "2026-12-12" }));
    const share = (f: (s: string) => boolean) => list.filter((b) => f(b.status)).length / list.length;
    expect(share((s) => s === "completed")).toBeGreaterThan(0.78);
    expect(share((s) => s.startsWith("cancelled"))).toBeGreaterThan(0.03);
    expect(share((s) => s === "no_show")).toBeGreaterThan(0.03);
    const reviews = list.flatMap((b) => (b.review ? [b.review.rating] : []));
    expect(reviews.length).toBeGreaterThan(20);
    expect(Math.min(...reviews)).toBeGreaterThanOrEqual(3);
    for (const b of list) expect(b.clientName).toMatch(/^[А-ЯІЇЄҐ][а-яіїєґ']+ [А-ЯІЇЄҐ][а-яіїєґ']+$/);
  });
});

describe("DemoSource", () => {
  it("serves the preset catalog with no D1 writes", async () => {
    const { t, tenant } = await demoTenant();
    const source = dataSourceFor(t.db, tenant, NOW);
    expect(source).toBeInstanceOf(DemoSource);
    expect(await source.catalog(tenant)).toEqual(presetCatalog("salon", tenant.id));
    expect(t.written.total).toBe(0);
    expect(await t.db.select().from(services).all()).toHaveLength(0);
  });

  it("DM-05: the first change copies the catalog to D1 exactly once", async () => {
    const { t, tenant } = await demoTenant();
    const source = new DemoSource(t.db, NOW);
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
    await new DemoSource(t.db, NOW).ensureCatalogInDb(tenant);
    // Not a hard product limit — a guard against the copy growing silently (06-architecture §5).
    expect(t.written.total).toBeLessThan(400);
  });

  it("ProductionSource never copies, never invents and reads D1 only", async () => {
    const { t, tenant } = await demoTenant();
    const prod = new ProductionSource(t.db);
    expect(await prod.ensureCatalogInDb(tenant)).toBe(false);
    expect(await prod.syntheticClients(tenant)).toEqual([]);
    await expect(prod.catalog(tenant)).rejects.toThrow();
  });
});

// ── Through the API ─────────────────────────────────────────────────────────

let api: TestApi;
let guest: Caller;
let mono: FakeMono;

beforeEach(() => {
  mono = installFakeMono();
  vi.spyOn(Math, "random").mockReturnValue(0.42); // the sandbox's seed: the same salon in every run
  api = createTestApi({ MONO_TOKEN, CONTACT_LINKS: '[{"label":"Telegram","url":"https://t.me/example"}]' });
  guest = api.as(GUEST);
});
afterEach(() => {
  mono.restore();
  vi.restoreAllMocks();
});

const at = (ms: number) => (clock.now = () => ms);
const one = <T = Record<string, unknown>>(sql: string) => ({ ...(api.t.sqlite.prepare(sql).get() as object) }) as T;
const count = (table: string) => one<{ n: number }>(`select count(*) n from ${table}`).n;

/** Opens the sandbox; returns its id. */
async function open(): Promise<string> {
  expect((await guest("GET", "/api/me")).status).toBe(200);
  return one<{ id: string }>(`select id from tenants where owner_tg_id = ${GUEST.id}`).id;
}

/** Books the first free time, as the app would offer it. */
async function book(tid: string, service = "manicure-classic", from?: string) {
  let slot: { startAt: number; masterIds?: string[] } | undefined;
  if (!from) slot = (await guest("GET", `/api/slots/nearest?services=${SVC(tid, service)}&master=any`)).body.slots[0];
  for (let date = from; date && !slot; date = addDays(date, 1)) {
    const day = (await guest("GET", `/api/slots?services=${SVC(tid, service)}&master=any&date=${date}`)).body;
    slot = [...day.morning, ...day.afternoon, ...day.evening][0];
  }
  if (!slot) throw new Error("no free time");
  const b = await guest("POST", "/api/bookings", bookingBody(tid, slot.startAt, { services: [SVC(tid, service)], master: slot.masterIds?.[0] ?? OKSANA(tid) }));
  expect(b.status, JSON.stringify(b.body)).toBe(201);
  return b.body;
}

interface Row {
  id: string;
  synthetic: boolean;
  masterId: string;
  startAt: number;
  endAt: number;
  status: string;
  items: { serviceId: string }[];
}
const week = () => guest("GET", "/api/admin/schedule?from=2026-12-14&to=2026-12-20").then((r) => r.body.bookings as Row[]);

describe("A living salon from the first minute (D-01, D-02)", () => {
  it("schedule, statistics, ratings and clients — with nothing but the sandbox itself in D1", async () => {
    await open();
    expect((await week()).length).toBeGreaterThan(50);
    const stats = (await guest("GET", "/api/admin/stats?from=2026-11-14&to=2026-12-13")).body;
    expect(stats.current.bookings).toBeGreaterThan(300);
    expect(stats.current.rating).toBeGreaterThan(4);
    expect(stats.previous.bookings).toBeGreaterThan(300);
    for (const m of stats.masters) expect(m.loadPct).toBeGreaterThan(35);
    const salon = (await guest("GET", "/api/salon")).body.salon;
    expect(salon.masters.reduce((n: number, m: { rating: { count: number } | null }) => n + (m.rating?.count ?? 0), 0)).toBeGreaterThan(20);
    for (const t of ["bookings", "clients", "reviews", "services", "masters", "demo_overrides", "scheduled_jobs"]) expect(count(t), t).toBe(0);
  });

  it("DM-13: no screen sorts by the language tables: loading them takes over half of the CPU limit", async () => {
    await open();
    const compare = vi.spyOn(String.prototype, "localeCompare");
    for (const path of ["/api/salon", "/api/admin/stats?from=2026-11-14&to=2026-12-13", "/api/admin/clients?q=", "/api/admin/schedule?from=2026-12-14&to=2026-12-20"])
      expect((await guest("GET", path)).status, path).toBe(200);
    expect(compare).not.toHaveBeenCalled();
    compare.mockRestore();
  });

  it("made-up clients: the list, the search, the card; they can't be blocked", async () => {
    const tid = await open();
    const list = (await guest("GET", "/api/admin/clients?q=")).body.clients;
    expect(list).toHaveLength(30);
    const c = list[0];
    expect(c).toMatchObject({ synthetic: true, phone: null });
    const found = (await guest("GET", `/api/admin/clients?q=${encodeURIComponent(c.name.toLowerCase())}`)).body.clients;
    expect(found.map((x: { id: string }) => x.id)).toContain(c.id);
    const card = (await guest("GET", `/api/admin/clients/${c.id}`)).body;
    expect(card.client.name).toBe(c.name);
    expect(card.bookings.filter((b: { status: string }) => b.status === "completed")).toHaveLength(c.visits);
    await guest("POST", `/api/admin/clients/${c.id}/block`);
    expect(count("clients")).toBe(0);
    // A real client comes first.
    await book(tid);
    expect((await guest("GET", "/api/admin/clients?q=")).body.clients[0].synthetic).toBeUndefined();
  });

  it.each(PRESETS)("DM-11: %s — the visitor already has three past visits, rated, newest first; nothing is written", async (preset) => {
    const { t, tenant } = await demoTenant(preset);
    const ids = new Set(presetCatalog(preset, "ten1").services.map((s) => s.id));
    for (let d = 0; d < 14; d++) {
      const now = NOW + d * DAY;
      const list = await new DemoSource(t.db, now).visitorHistory(tenant);
      expect(list).toHaveLength(3);
      expect(new Set(list.map((b) => b.services[0]!.id)).size).toBe(3);
      expect(list.map((b) => b.startAt)).toEqual(list.map((b) => b.startAt).sort((a, b) => b - a));
      for (const b of list) {
        expect(b.status).toBe("completed");
        expect(b.endAt).toBeLessThan(now - 2 * DAY);
        expect(ids).toContain(b.services[0]!.id);
      }
    }
    expect(t.written.total).toBe(0);
    expect(await new ProductionSource(t.db).visitorHistory(tenant)).toEqual([]);
  });

  it("DM-11: «Минулі» of a new visitor is not empty, «Майбутні» is; own visits join the list", async () => {
    const tid = await open();
    const past = (await guest("GET", "/api/bookings/my?tab=past")).body.bookings;
    expect(past).toHaveLength(3);
    for (const b of past) {
      expect(b).toMatchObject({ status: "completed", reviewed: true, prepayMinor: 0, icsUrl: null, groupId: null });
      expect(b.masterName).toBeTruthy();
      expect(b.items[0].name.en).toBeTruthy();
      expect((await guest("POST", `/api/bookings/${b.id}/cancel`)).status).toBe(404);
    }
    expect(past.every(isMadeUp)).toBe(true);
    expect((await guest("GET", "/api/bookings/my?tab=upcoming")).body.bookings).toEqual([]);
    expect(count("bookings")).toBe(0);
    const { booking } = await book(tid);
    await guest("POST", `/api/bookings/${booking.id}/cancel`);
    const both = (await guest("GET", "/api/bookings/my?tab=past")).body.bookings;
    expect(both).toHaveLength(4);
    expect(both[0].id).toBe(booking.id);
    expect(isMadeUp(both[0])).toBe(false);
  });

  it("SL-14: a made-up visit holds its time: the client can't take it", async () => {
    const tid = await open();
    const busy = (await week()).find((b) => b.startAt > NOW + 2 * H)!;
    const r = await guest("POST", "/api/bookings", bookingBody(tid, busy.startAt, { services: [busy.items[0]!.serviceId], master: busy.masterId }));
    expect(r.body.error.code).toBe("SLOT_TAKEN");
  });

  it.each(PRESETS)("%s: every service can be booked within the horizon, most within a week", async (preset) => {
    const tid = await open();
    await guest("POST", "/api/demo/preset", { preset });
    const all = getPreset(preset).services;
    let soon = 0;
    for (const s of all) {
      api.limits.read.counts.clear();
      const r = await guest("GET", `/api/slots/nearest?services=${SVC(tid, s.key)}&master=any`);
      expect(r.body.slots.length, s.key).toBeGreaterThan(0);
      if (r.body.slots[0].startAt < NOW + 7 * DAY) soon++;
    }
    expect(soon / all.length).toBeGreaterThan(0.8);
  });
});

describe("DM-03: the admin's changes to made-up visits", () => {
  it("cancelled → the time is free; «no-show» → the status follows; nothing else is written", async () => {
    await open();
    const ahead = (await week()).find((b) => b.startAt > NOW + DAY)!;
    expect((await guest("POST", `/api/admin/bookings/${ahead.id}/cancel`, { version: 1 })).status).toBe(200);
    at(NOW + 8 * H);
    const past = (await week()).find((b) => b.status === "completed")!;
    expect((await guest("POST", `/api/admin/bookings/${past.id}/no-show`, { version: 1 })).status).toBe(200);
    const now = new Map((await week()).map((b) => [b.id, b.status]));
    expect(now.get(ahead.id)).toBe("cancelled_salon");
    expect(now.get(past.id)).toBe("no_show");
    expect(count("demo_overrides")).toBe(2);
    expect(count("bookings")).toBe(0);
  });
});

describe("DM-04: the reset", () => {
  it("the demo day starts at 04:00 in Kyiv", () => {
    const midnight = dayRangeUtc("2026-12-15", TZ).from;
    expect(demoDayOf(midnight + 3 * H + 59 * MIN, TZ)).toBe("2026-12-14");
    expect(demoDayOf(midnight + 4 * H, TZ)).toBe("2026-12-15");
  });

  it("daily: clears the visitor's own sandbox once a day and nobody else's; the niche stays", async () => {
    const tid = await open();
    await guest("POST", "/api/demo/preset", { preset: "sto" });
    await book(tid, "oil-change");
    expect((await guest("PATCH", "/api/admin/settings", { salon: { name: "Моє СТО" }, rules: { bufferMin: 15 }, theme: "sand" })).status).toBe(200);
    await new DemoSource(api.t.db, NOW).ensureCatalogInDb((await getTenant(api.t.db, tid))!);
    const other = api.as({ id: 902, first_name: "Друга", language_code: "uk" });
    await other("GET", "/api/me");
    await other("PATCH", "/api/admin/settings", { salon: { name: "Чужий салон" } });

    at(NOW + 12 * H); // the same day
    await guest("GET", "/api/me");
    expect(count("bookings")).toBe(1);

    at(NOW + DAY);
    // The app opens with several requests at once: one of them resets, the others see the result.
    const [me] = await Promise.all([guest("GET", "/api/me"), guest("GET", "/api/salon"), guest("GET", "/api/bookings/my?tab=upcoming")]);
    expect(me.body.me.salon).toEqual({ name: getPreset("sto").name, preset: "sto", theme: getPreset("sto").theme });
    for (const t of ["bookings", "booking_items", "services", "service_categories", "masters", "working_hours", "breaks", "master_services", "locations"]) expect(count(t), t).toBe(0);
    expect(one(`select catalog_materialized c, demo_day d from tenants where id = '${tid}'`)).toEqual({ c: 0, d: "2026-12-15" });
    expect(one("select name from tenants where owner_tg_id = 902")).toEqual({ name: "Чужий салон" });

    const written = api.t.written.total;
    await guest("GET", "/api/salon");
    expect(api.t.written.total).toBe(written);
    await book(tid, "oil-change");
    await guest("GET", "/api/me");
    expect(count("bookings")).toBe(1);
  });

  it("buttons in the chat do not reset: a reminder sent in the evening still works in the morning", async () => {
    const tid = await open();
    const { booking } = await book(tid, "manicure-classic", "2026-12-17");
    at(NOW + DAY);
    const from = { id: GUEST.id, is_bot: false, first_name: GUEST.first_name, language_code: "uk" };
    const chat = { id: GUEST.id, type: "private", first_name: GUEST.first_name };
    const message = { message_id: 5, date: 1, chat, text: "…" };
    await call(
      api.env,
      "POST",
      "/bot/webhook",
      { update_id: 77, callback_query: { id: "1", from, chat_instance: "1", data: `r:confirm:${booking.id}`, message } },
      { "X-Telegram-Bot-Api-Secret-Token": "s3cret" },
    );
    expect(count("bookings")).toBe(1);
  });

  it("«Скинути демо»: at once, after an unpaid invoice too; a late webhook changes nothing", async () => {
    const tid = await open();
    const { booking } = await book(tid, "nail-extension");
    expect(count("payments")).toBe(1);
    expect((await guest("POST", "/api/demo/reset")).status).toBe(200);
    for (const t of ["bookings", "payments", "booking_items", "scheduled_jobs"]) expect(count(t), t).toBe(0);
    const { body, headers } = mono.signed(mono.set("inv1", "success"));
    expect((await call(api.env, "POST", "/pay/mono/webhook", body, headers)).status).toBe(200);
    expect((await guest("POST", `/api/bookings/${booking.id}/cancel`)).body.error.code).toBe("NOT_FOUND");
    await book(tid); // and it works again
  });

  it("the catalog copied to D1 between the read and the reset: the second try clears it", async () => {
    const tid = await open();
    const stale = (await getTenant(api.t.db, tid))!;
    await new DemoSource(api.t.db, NOW).ensureCatalogInDb({ ...stale });
    const fresh = await refreshSandbox(api.t.db, api.env, stale, NOW);
    expect(fresh.catalogMaterialized).toBe(0);
    expect(count("masters")).toBe(0);
  });
});

describe("DM-07: another niche or style in one request", () => {
  it.each(PRESETS.filter((p) => p !== "salon"))("%s: its name, theme, services and the visitor's master", async (preset) => {
    const tid = await open();
    await book(tid);
    const me = (await guest("POST", "/api/demo/preset", { preset })).body.me;
    const p = getPreset(preset);
    expect(me.salon).toEqual({ name: p.name, preset, theme: p.theme });
    expect(me.roles.masterId).toBe(`${tid}:m:${p.demoMasterKey}`);
    expect(me.clientName).toBe("Олена");
    const salon = (await guest("GET", "/api/salon")).body.salon;
    expect(salon.cover).toBe(p.cover);
    expect(salon.services).toHaveLength(p.services.length);
    const mine = await guest("GET", "/api/master/schedule?from=2026-12-14&to=2026-12-20");
    expect(mine.body.bookings.length).toBeGreaterThan(5);
    expect(count("bookings")).toBe(0);
  });

  it("the style is separate: it stays until the niche changes", async () => {
    await open();
    expect((await guest("POST", "/api/demo/theme", { theme: "sage" })).body.me.salon).toMatchObject({ preset: "salon", theme: "sage" });
    expect((await guest("GET", "/api/salon")).body.salon.theme).toBe("sage");
    expect((await guest("POST", "/api/demo/preset", { preset: "clinic" })).body.me.salon.theme).toBe(getPreset("clinic").theme);
    expect((await guest("POST", "/api/demo/preset", { preset: "bakery" })).status).toBe(422);
  });

  it("DM-10: tapping the style many times in a row never blocks the other changes", async () => {
    await open();
    for (const theme of ["sage", "sand", "powder", "sage", "sand", "powder", "sage", "sand", "powder", "sage", "sand", "powder"])
      expect((await guest("POST", "/api/demo/theme", { theme })).status).toBe(200);
    expect((await guest("POST", "/api/demo/preset", { preset: "clinic" })).status).toBe(200);
    // A booking or a reschedule still has its whole minute's allowance.
    expect(api.limits.write.counts.get(`write:${GUEST.id}`) ?? 0).toBe(0);
  });

  describe("DM-10: saving the style", () => {
    const WAIT = 800;
    function picker() {
      const sent: string[] = [];
      const shown: string[] = [];
      const errors: unknown[] = [];
      const answers: { ok: () => void; fail: () => void }[] = [];
      const saver = latestOnly(
        (v: string) => new Promise<string>((ok, no) => (sent.push(v), answers.push({ ok: () => ok(v), fail: () => no(new Error(v)) }))),
        (v) => void shown.push(v),
        (e) => void errors.push(e),
        WAIT,
      );
      return { sent, shown, errors, answers, saver };
    }
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("quick taps → one request with the last choice", async () => {
      const p = picker();
      for (const v of ["sage", "sand", "powder", "sage"]) p.saver.choose(v);
      expect(p.sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(WAIT);
      p.answers[0]!.ok();
      await vi.advanceTimersByTimeAsync(WAIT);
      expect([p.sent, p.shown]).toEqual([["sage"], ["sage"]]);
    });

    it("a tap while the previous choice is being saved: its answer does not paint back, requests do not overlap", async () => {
      const p = picker();
      p.saver.choose("sage");
      await vi.advanceTimersByTimeAsync(WAIT);
      p.saver.choose("sand"); // waits for its own 0.8 s
      p.answers[0]!.ok();
      await vi.advanceTimersByTimeAsync(0);
      expect([p.sent, p.shown]).toEqual([["sage"], []]);
      await vi.advanceTimersByTimeAsync(WAIT);
      expect(p.sent).toEqual(["sage", "sand"]);
      p.saver.choose("powder");
      await vi.advanceTimersByTimeAsync(WAIT * 2); // the second request is still on its way
      expect(p.sent).toHaveLength(2);
      p.answers[1]!.fail(); // overtaken: nobody needs to know
      await vi.advanceTimersByTimeAsync(0);
      p.answers[2]!.ok();
      await vi.advanceTimersByTimeAsync(0);
      expect([p.sent.at(-1), p.shown, p.errors]).toEqual(["powder", ["powder"], []]);
    });

    it("a new niche right after a style: the style is not sent, or its request ends first", async () => {
      const p = picker();
      p.saver.choose("sage");
      await p.saver.cancel();
      await vi.advanceTimersByTimeAsync(WAIT * 2);
      expect(p.sent).toEqual([]);

      p.saver.choose("sand");
      await vi.advanceTimersByTimeAsync(WAIT);
      let free = false;
      void p.saver.cancel().then(() => (free = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(free).toBe(false);
      p.answers[0]!.ok();
      await vi.advanceTimersByTimeAsync(0);
      expect([free, p.shown]).toEqual([true, []]);
    });
  });

  it("the route tells the role", () => {
    const paths = ["/", "/my", "/book/time", "/admin", "/admin/stats", "/master", "/administrator"];
    expect(paths.map(roleOf)).toEqual(["client", "client", "client", "admin", "admin", "master", "client"]);
  });
});

/** Tables that only the visitor's own edits may fill. A row here after a plain visit = somebody seeds the demo. */
const NEVER_SEEDED = ["services", "service_categories", "masters", "master_services", "working_hours", "breaks", "locations", "time_off", "reviews", "demo_overrides"];
const BUDGET = 80;

/** Every screen of the three roles, a paid booking, its cancellation. Returns the rows written. */
async function fullVisit(): Promise<number> {
  const before = api.t.written.total;
  // The app starts with parallel requests: the sandbox must not be paid for more than once.
  await Promise.all([guest("GET", "/api/me"), guest("GET", "/api/salon"), guest("GET", "/api/bookings/my?tab=upcoming"), guest("GET", "/api/bookings/my?tab=past")]);
  const tid = one<{ id: string }>("select id from tenants").id;
  for (const path of [
    "/api/admin/schedule?from=2026-12-14&to=2026-12-20",
    "/api/admin/stats?from=2026-11-14&to=2026-12-13",
    "/api/admin/clients?q=",
    "/api/admin/settings",
    "/api/master/schedule?from=2026-12-14&to=2026-12-20",
    `/api/availability?services=${SVC(tid, "manicure-classic")}&master=any&from=2026-12-14&days=14`,
  ])
    expect((await guest("GET", path)).status, path).toBe(200);
  const r = await book(tid, "nail-extension");
  expect(r.payment?.pageUrl).toContain("pay.mbnk.biz");
  const { body, headers } = mono.signed(mono.set("inv1", "success"));
  await call(api.env, "POST", "/pay/mono/webhook", body, headers);
  expect((await guest("POST", `/api/bookings/${r.booking.id}/cancel`)).status).toBe(200);
  return api.t.written.total - before;
}

describe("DM-06: the budget of D1 writes", () => {
  it(`the first entry, every screen, a paid booking and its cancellation write ≤ ${BUDGET} rows; nothing is seeded`, async () => {
    const rows = await fullVisit();
    expect(rows, JSON.stringify(api.t.written.byTable)).toBeLessThanOrEqual(BUDGET);
    for (const t of NEVER_SEEDED) expect(count(t), `${t}: the demo must not be seeded`).toBe(0);
    expect(one("select (select count(*) from bookings) b, (select count(*) from clients) c, (select count(*) from tenants) t")).toEqual({ b: 1, c: 1, t: 1 });
  });

  it("one day of the made-up schedule written to D1 would already break the budget", async () => {
    const tid = await open();
    await book(tid);
    const [row] = await api.t.db.select().from(bookings).all();
    const before = api.t.written.total;
    for (const s of generateDemoBookings(request({ tenantId: tid, fromDate: "2026-12-15", toDate: "2026-12-15" })))
      await api.t.db.insert(bookings).values({ ...row!, id: s.id, idempotencyKey: idemKey(), masterId: s.masterId, startAt: s.startAt, endAt: s.endAt });
    expect(api.t.written.total - before).toBeGreaterThan(BUDGET);
  });

  it("the whole life of a visitor, removal included, fits the day's limit of sandboxes", async () => {
    const visit = await fullVisit();
    const before = api.t.written.total;
    at(cleanupAt(4));
    await runScheduled(api.env, clock.now());
    expect(count("tenants")).toBe(0);
    const removal = api.t.written.total - before;
    expect((visit + removal) * MAX_SANDBOXES_PER_DAY, `visit ${visit}, removal ${removal}`).toBeLessThanOrEqual(80_000);
  });
});

/** 04:10 in Kyiv, `days` after the test's Monday. */
const cleanupAt = (days: number) => localToUtc(addDays("2026-12-14", days), 4 * 60 + 10, TZ);

describe("Abandoned sandboxes", () => {
  it("removed after 3 days with the visitor's name and phone; others stay; the visitor can come back", async () => {
    const tid = await open();
    await book(tid);
    await new DemoSource(api.t.db, NOW).ensureCatalogInDb((await getTenant(api.t.db, tid))!);
    api.t.sqlite.exec("update users set phone = '+380000000000'");
    at(cleanupAt(3));
    await api.as({ id: 902, first_name: "Друга", language_code: "uk" })("GET", "/api/me");
    await runScheduled(api.env, clock.now());
    expect(count("tenants")).toBe(2); // not 3 full days yet

    at(cleanupAt(4) - 20 * MIN); // 03:50: not the time
    await runScheduled(api.env, clock.now());
    expect(count("tenants")).toBe(2);

    at(cleanupAt(4));
    const counter = { n: 0 };
    await runScheduled(api.env, clock.now(), counter);
    expect(counter.n).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(one("select owner_tg_id o from tenants")).toEqual({ o: 902 });
    for (const t of ["bookings", "clients", "services", "masters", "booking_items"]) expect(count(t), t).toBe(0);
    expect(one(`select count(*) n from scheduled_jobs where tenant_id = '${tid}'`)).toEqual({ n: 0 });
    expect(await getUser(api.t.db, GUEST.id)).toMatchObject({ firstName: "", username: null, phone: null });

    expect((await guest("GET", "/api/me")).body.me).toMatchObject({ firstName: "Гість", phone: null });
  });

  it("a few per run; never in production", async () => {
    for (let i = 0; i < SANDBOXES_PER_RUN + 2; i++) await api.as({ id: 1000 + i, first_name: "А" })("GET", "/api/me");
    at(cleanupAt(5));
    expect(clock.now() - NOW).toBeGreaterThan(IDLE_MS);
    await runScheduled({ ...api.env, MODE: "production" }, clock.now());
    expect(count("tenants")).toBe(SANDBOXES_PER_RUN + 2);
    await runScheduled(api.env, clock.now());
    expect(count("tenants")).toBe(2);
    await runScheduled(api.env, clock.now());
    expect(count("tenants")).toBe(0);
  });
});

describe("The day's limit of new sandboxes", () => {
  it("parallel first requests make one sandbox and count once", async () => {
    await Promise.all(Array.from({ length: 5 }, () => guest("GET", "/api/me")));
    expect(count("tenants")).toBe(1);
    expect(count("memberships")).toBe(2);
    expect(one("select sandboxes s from daily_stats")).toEqual({ s: 1 });
  });

  it("over the limit: DEMO_BUSY with the developer's contacts; those who have a sandbox go on; tomorrow is open", async () => {
    await open();
    api.t.sqlite.exec(`update daily_stats set sandboxes = ${MAX_SANDBOXES_PER_DAY}`);
    const late = api.as({ id: 903, first_name: "Пізно", language_code: "uk" });
    const r = await late("GET", "/api/me");
    expect(r.status).toBe(503);
    expect(r.body.error).toEqual({ code: "DEMO_BUSY", details: { links: [{ label: "Telegram", url: "https://t.me/example" }] } });
    expect((await guest("GET", "/api/me")).status).toBe(200);
    expect(count("tenants")).toBe(1);
    at(NOW + DAY);
    expect((await late("GET", "/api/me")).status).toBe(200);
  });

  it("exactly that many", async () => {
    const t = createTestDb();
    for (let i = 1; i <= 3; i++) {
      const user = await syncUser(t.db, { tgId: i, firstName: "А", lastName: null, username: null, lang: "uk" }, null, NOW);
      const made = createSandbox(t.db, { DEFAULT_TIMEZONE: TZ }, user, NOW, 2);
      if (i <= 2) expect((await made).ownerTgId).toBe(i);
      else await expect(made).rejects.toMatchObject({ code: "DEMO_BUSY" });
    }
  });
});
