// Client API end to end (06-architecture §7.2): demo sandbox, salon, slots, limits RU-01…05 at API level,
// cancel, review, errors and rate limits.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODES } from "../shared/types";
import { buildIcs, foldIcsLine } from "../src/core/ics";
import { findClientByTg, getClient } from "../src/db/repos/clients";
import { jobsForRef } from "../src/db/repos/jobs";
import { installFakeMono, MONO_TOKEN, type FakeMono } from "./helpers/fakeMono";
import { bookingBody, createTestApi, H, kyiv, NOW, OKSANA, productionSalon, SVC, type TestApi } from "./helpers/api";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

const OLGA = { id: 501, first_name: "Ольга", language_code: "uk" };
const TUE = "2026-12-15";

let mono: FakeMono;
beforeEach(() => void (mono = installFakeMono()));
afterEach(() => mono.restore());

function count(api: TestApi, table: string): number {
  return Number((api.t.sqlite.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n);
}

async function prod() {
  const api = createTestApi({ MODE: "production", MONO_TOKEN });
  const tenant = await productionSalon(api);
  return { api, tenantId: tenant.id, olga: api.as(OLGA) };
}

describe("Demo: the first request creates the visitor's sandbox (F-D1)", () => {
  it("tenant + admin + master «Oksana»; the second request reuses it", async () => {
    const api = createTestApi();
    const first = await api.as(OLGA)("GET", "/api/me");
    expect(first.status).toBe(200);
    const tenantId = (api.t.sqlite.prepare("select id from tenants").get() as { id: string }).id;
    expect(first.body.me).toMatchObject({
      tgId: OLGA.id,
      lang: "uk",
      mode: "demo",
      hasPhone: false,
      phone: null,
      blocked: false,
      mustPrepay: false,
      clientName: null,
      roles: { client: true, admin: true, masterId: OKSANA(tenantId) },
      salon: { name: "Lumi Beauty Studio", preset: "salon", theme: "powder" },
    });
    await api.as(OLGA)("GET", "/api/me");
    expect(count(api, "tenants")).toBe(1);
    expect(count(api, "memberships")).toBe(2);
  });

  it("D-05: demo /me carries the developer's contact links for «Хочу такого бота»", async () => {
    const api = createTestApi({ CONTACT_LINKS: '[{"label":"Telegram","url":"https://t.me/x"},{"label":"bad","url":"http://x"}]' });
    expect((await api.as(OLGA)("GET", "/api/me")).body.me.devLinks).toEqual([{ label: "Telegram", url: "https://t.me/x" }]);
    const { olga } = await prod();
    expect((await olga("GET", "/api/me")).body.me.devLinks).toEqual([]);
  });

  it("two parallel first requests still make one sandbox", async () => {
    const api = createTestApi();
    const [a, b] = await Promise.all([api.as(OLGA)("GET", "/api/me"), api.as(OLGA)("GET", "/api/me")]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(count(api, "tenants")).toBe(1);
  });

  it("first entry is cheap on D1: ≤ 15 written rows (06-architecture §5)", async () => {
    const api = createTestApi();
    api.t.resetWritten();
    await api.as(OLGA)("GET", "/api/me");
    expect(api.t.written.total).toBeLessThanOrEqual(15);
    api.t.resetWritten();
    await api.as(OLGA)("GET", "/api/salon");
    expect(api.t.written.total).toBe(0); // later reads write nothing
  });

  it("language: English Telegram → en; PATCH /api/me changes it and the name", async () => {
    const api = createTestApi();
    const me = api.as({ id: 502, first_name: "John", language_code: "en-GB" });
    expect((await me("GET", "/api/me")).body.me.lang).toBe("en");
    const r = await me("PATCH", "/api/me", { lang: "uk", name: "  Джон " });
    expect(r.body.me).toMatchObject({ lang: "uk", clientName: "Джон" });
    expect((await me("GET", "/api/me")).body.me.lang).toBe("uk");
  });

  it("CT-01: a phone typed by hand is normalized, saved and shown to the salon; a wrong one is refused", async () => {
    const { api, tenantId, olga } = await prod();
    expect((await olga("GET", "/api/me")).body.me.hasPhone).toBe(false);
    const r = await olga("PATCH", "/api/me", { name: "Оля", phone: "050 000 00 17" });
    expect(r.body.me).toMatchObject({ hasPhone: true, phone: "+380500000017", clientName: "Оля" });
    // The salon already has this client: a corrected number reaches its client card too.
    await olga("PATCH", "/api/me", { phone: "+380 50 000 00 24" });
    expect((await findClientByTg(api.t.db, tenantId, OLGA.id))?.phone).toBe("+380500000024");
    const bad = await olga("PATCH", "/api/me", { phone: "050 000" });
    expect(bad).toMatchObject({ status: 422, body: { error: { code: "VALIDATION" } } });
    expect((await olga("GET", "/api/me")).body.me.phone).toBe("+380500000024");
  });
});

describe("GET /api/salon", () => {
  it("salon card, visible catalog, ETag → 304", async () => {
    const { api, olga } = await prod();
    const r = await olga("GET", "/api/salon");
    expect(r.status).toBe(200);
    const salon = r.body.salon;
    expect(salon).toMatchObject({ name: "Lumi Beauty Studio", timezone: "Europe/Kyiv", theme: "powder" });
    expect(salon.masters).toHaveLength(4);
    expect(salon.categories).toHaveLength(4);
    expect(salon.services.length).toBeGreaterThanOrEqual(10);
    const etag = r.headers.get("ETag");
    expect(etag).toBeTruthy();
    const again = await olga("GET", "/api/salon", undefined, { "If-None-Match": etag! });
    expect(again.status).toBe(304);
    // Hidden services disappear for clients
    api.t.sqlite.prepare("update services set visible = 0 where id like '%polish-removal'").run();
    const hidden = await olga("GET", "/api/salon", undefined, { "If-None-Match": etag! });
    expect(hidden.status).toBe(200);
    expect(hidden.body.salon.services.some((s: { id: string }) => s.id.endsWith("polish-removal"))).toBe(false);
  });

  it("master rating from reviews", async () => {
    const { api, tenantId, olga } = await prod();
    const made = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    api.t.sqlite.prepare("update bookings set status = 'completed'").run();
    await olga("POST", `/api/bookings/${made.body.booking.id}/review`, { rating: 4 });
    const oksana = (await olga("GET", "/api/salon")).body.salon.masters.find((m: { id: string }) => m.id === OKSANA(tenantId));
    expect(oksana.rating).toEqual({ avg: 4, count: 1 });
  });
});

describe("Slots", () => {
  it("GET /api/slots: Oksana's Tuesday grouped morning / afternoon / evening, break excluded", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("GET", `/api/slots?services=${SVC(tenantId, "manicure-classic")}&master=${OKSANA(tenantId)}&date=${TUE}`);
    expect(r.status).toBe(200);
    const all = [...r.body.morning, ...r.body.afternoon, ...r.body.evening].map((s: { startAt: number }) => s.startAt);
    expect(r.body.morning[0].startAt).toBe(kyiv(TUE, "10:00"));
    expect(all).not.toContain(kyiv(TUE, "13:30")); // would run into the 14:00 break
    expect(all).not.toContain(kyiv(TUE, "14:00"));
    expect(all).toContain(kyiv(TUE, "14:30"));
    expect(r.body.evening[0].startAt).toBe(kyiv(TUE, "17:00"));
    expect(r.body.evening.at(-1).startAt).toBe(kyiv(TUE, "18:00")); // last 60-min slot before 19:00
  });

  it("GET /api/availability: free count per day; Sunday is a day off for Oksana", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("GET", `/api/availability?services=${SVC(tenantId, "manicure-classic")}&master=${OKSANA(tenantId)}&from=2026-12-14&days=7`);
    expect(r.body.days).toHaveLength(7);
    const sunday = r.body.days.find((d: { date: string }) => d.date === "2026-12-20");
    expect(sunday.free).toBe(0);
    expect(r.body.days.find((d: { date: string }) => d.date === TUE).free).toBeGreaterThan(20);
  });

  it("GET /api/slots/nearest: 3 slots; today respects the 60-minute lead time", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("GET", `/api/slots/nearest?services=${SVC(tenantId, "manicure-classic")}&master=any`);
    expect(r.body.slots).toHaveLength(3);
    expect(r.body.slots[0].startAt).toBe(kyiv("2026-12-14", "09:00")); // Monday: Maryna from 09:00, now 08:00
  });

  it("a master who can't do all chosen services → 422 VALIDATION (S-MASTER empty state)", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("GET", `/api/slots?services=${SVC(tenantId, "manicure-classic")},${SVC(tenantId, "haircut-women")}&master=${OKSANA(tenantId)}&date=${TUE}`);
    expect(r).toMatchObject({ status: 422, body: { error: { code: "VALIDATION", details: { fields: ["master"] } } } });
  });
});

describe("Client limits at API level (RU-01…05)", () => {
  it("RU-01: three future bookings → the fourth is 422 LIMIT_ACTIVE", async () => {
    const { tenantId, olga } = await prod();
    for (const t of ["10:00", "12:00", "15:00"]) expect((await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, t)))).status).toBe(201);
    const r = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "17:00")));
    expect(r).toMatchObject({ status: 422, body: { error: { code: "LIMIT_ACTIVE" } } });
  });

  it("RU-02: a blocked client → 422 CLIENT_BLOCKED", async () => {
    const { api, tenantId, olga } = await prod();
    await olga("PATCH", "/api/me", { name: "Оля" });
    api.t.sqlite.prepare("update clients set blocked = 1").run();
    const r = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    expect(r).toMatchObject({ status: 422, body: { error: { code: "CLIENT_BLOCKED" } } });
    // S-BLOCKED: the Mini App learns it from /me and shows the text instead of the services list.
    expect((await olga("GET", "/api/me")).body.me.blocked).toBe(true);
  });

  it("RU-03: over the no-show threshold «pay on site» is refused; agreeing to prepay books with a hold", async () => {
    const { api, tenantId, olga } = await prod();
    await olga("PATCH", "/api/me", { name: "Оля" });
    api.t.sqlite.prepare("update clients set no_show_count = 1, late_cancel_count = 1").run();
    expect((await olga("GET", "/api/me")).body.me.mustPrepay).toBe(true);
    const refused = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00"), { payOnSite: true }));
    expect(refused).toMatchObject({ status: 422, body: { error: { code: "PREPAY_REQUIRED" } } });
    expect((await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")))).body.error.code).toBe("PREPAY_REQUIRED");
    const ok = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00"), { payOnSite: false }));
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({
      booking: { status: "pending_payment", paymentMode: "deposit", prepayMinor: 13_500, holdUntil: NOW + 15 * 60_000 },
      payment: { pageUrl: "https://pay.mbnk.biz/inv1" },
    });
    const kinds = (await jobsForRef(api.t.db, tenantId, ok.body.booking.id)).map((j) => j.kind);
    expect(kinds).toContain("expire_payment");
  });

  it("RU-04: cancel before the deadline — not late; after — late, counter +1, jobs cancelled", async () => {
    const { api, tenantId, olga } = await prod();
    const early = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    const c1 = await olga("POST", `/api/bookings/${early.body.booking.id}/cancel`);
    expect(c1.body).toMatchObject({ late: false, refundMinor: 0, booking: { status: "cancelled_client", lateCancel: false } });

    // Today 10:30, now 08:00, deadline 3 h before = 07:30 → already late.
    const soon = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv("2026-12-14", "10:30")));
    expect(soon.status).toBe(201);
    const c2 = await olga("POST", `/api/bookings/${soon.body.booking.id}/cancel`);
    expect(c2.body).toMatchObject({ late: true, booking: { status: "cancelled_client", lateCancel: true } });
    const client = await getClient(api.t.db, tenantId, (api.t.sqlite.prepare("select id from clients").get() as { id: string }).id);
    expect(client?.lateCancelCount).toBe(1);
    const jobs = await jobsForRef(api.t.db, tenantId, soon.body.booking.id);
    expect(jobs.every((j) => j.status === "cancelled")).toBe(true);

    // Repeated cancel: same answer, counter unchanged.
    const c3 = await olga("POST", `/api/bookings/${soon.body.booking.id}/cancel`);
    expect(c3.status).toBe(200);
    expect((await getClient(api.t.db, tenantId, client!.id))?.lateCancelCount).toBe(1);
    // Cancelled bookings move to «past», the slot is free again.
    expect((await olga("GET", "/api/bookings/my?tab=upcoming")).body.bookings).toEqual([]);
    expect((await olga("GET", "/api/bookings/my?tab=past")).body.bookings).toHaveLength(2);
    expect((await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")))).status).toBe(201);
  });

  it("RU-05: reschedule after the deadline → 422 DEADLINE_PASSED", async () => {
    const { tenantId, olga } = await prod();
    const soon = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv("2026-12-14", "10:30")));
    const r = await olga("POST", `/api/bookings/${soon.body.booking.id}/reschedule`, { startAt: kyiv(TUE, "12:00") });
    expect(r).toMatchObject({ status: 422, body: { error: { code: "DEADLINE_PASSED" } } });
  });
});

describe("Bookings", () => {
  it("POST /api/bookings: 201 with items, deadline, calendar link; manual approval → pending_approval", async () => {
    const { api, tenantId, olga } = await prod();
    const r = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00"), { services: [SVC(tenantId, "manicure-classic"), SVC(tenantId, "polish-removal")] }));
    expect(r.status).toBe(201);
    expect(r.body.booking).toMatchObject({
      status: "confirmed",
      masterName: "Оксана Коваль",
      startAt: kyiv(TUE, "10:00"),
      endAt: kyiv(TUE, "11:15"),
      totalMinor: 60_000,
      prepayMinor: 0,
      paymentMode: "onsite",
      cancelDeadlineAt: kyiv(TUE, "10:00") - 3 * H,
      reviewed: false,
    });
    expect(r.body.booking.items.map((i: { name: { en: string } }) => i.name.en)).toEqual(["Classic manicure", "Polish removal"]);
    expect(r.body.booking.icsUrl).toContain("/ics/");

    const settings = JSON.parse((api.t.sqlite.prepare("select settings from tenants").get() as { settings: string }).settings);
    api.t.sqlite.prepare("update tenants set settings = ?").run(JSON.stringify({ ...settings, manualApproval: true }));
    const r2 = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "15:00")));
    expect(r2.body.booking.status).toBe("pending_approval");
  });

  it("a deposit service → pending_payment with 30% rounded up to whole hryvnias", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00"), { services: [SVC(tenantId, "nail-extension")] }));
    expect(r.body.booking).toMatchObject({ status: "pending_payment", paymentMode: "deposit", totalMinor: 130_000, prepayMinor: 39_000 });
  });

  it("review: only a completed booking, once", async () => {
    const { api, tenantId, olga } = await prod();
    const made = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    const id = made.body.booking.id as string;
    expect((await olga("POST", `/api/bookings/${id}/review`, { rating: 5 })).body.error.code).toBe("VALIDATION");
    api.t.sqlite.prepare("update bookings set status = 'completed'").run();
    expect((await olga("POST", `/api/bookings/${id}/review`, { rating: 5, comment: "Дуже гарно" })).status).toBe(201);
    expect((await olga("POST", `/api/bookings/${id}/review`, { rating: 1 })).status).toBe(200);
    expect(count(api, "reviews")).toBe(1);
    expect((await olga("POST", `/api/bookings/${id}/review`, { rating: 6 })).status).toBe(422);
    const past = await olga("GET", "/api/bookings/my?tab=past");
    expect(past.body.bookings[0]).toMatchObject({ id, reviewed: true, icsUrl: null });
  });
});

describe("Errors and limits", () => {
  it("validation → 422 VALIDATION with field paths only", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("POST", "/api/bookings", { ...bookingBody(tenantId, kyiv(TUE, "10:00")), name: "", services: [] });
    expect(r.status).toBe(422);
    expect(r.body).toEqual({ error: { code: "VALIDATION", details: { fields: ["services", "name"] } } });
    expect((await olga("POST", "/api/bookings", "{not json")).body.error.code).toBe("VALIDATION");
    expect((await olga("GET", "/api/slots?services=a&master=any&date=tomorrow")).body.error.details.fields).toEqual(["date"]);
  });

  it("body over 32 KB → 422 VALIDATION", async () => {
    const { tenantId, olga } = await prod();
    const r = await olga("POST", "/api/bookings", { ...bookingBody(tenantId, kyiv(TUE, "10:00")), pad: "x".repeat(33 * 1024) });
    expect(r).toMatchObject({ status: 422, body: { error: { code: "VALIDATION" } } });
  });

  it("4 services in one visit → 422 (SL-08: up to 3)", async () => {
    const { tenantId, olga } = await prod();
    const s = ["manicure-classic", "manicure-gel", "polish-removal", "nail-extension"].map((k) => SVC(tenantId, k));
    expect((await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00"), { services: s }))).status).toBe(422);
  });

  it("rate limit: the 11th booking action in a minute → 429 RATE_LIMITED (08-quality §3.4)", async () => {
    const { tenantId, olga } = await prod();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "08:00")))).status);
    expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true); // out of hours, but counted
    expect(statuses[10]).toBe(429);
    const last = await olga("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    expect(last.body).toEqual({ error: { code: "RATE_LIMITED" } });
    // Reads have their own, bigger budget
    expect((await olga("GET", `/api/slots?services=${SVC(tenantId, "manicure-classic")}&master=any&date=${TUE}`)).status).toBe(200);
  });

  it("unknown /api path → 404 NOT_FOUND; every error code is from the §7.1 list", async () => {
    const { olga } = await prod();
    const r = await olga("GET", "/api/nope");
    expect(r).toMatchObject({ status: 404, body: { error: { code: "NOT_FOUND" } } });
    expect(ERROR_CODES).toContain(r.body.error.code);
  });
});

describe(".ics file (core/ics)", () => {
  it("escapes text and folds long lines to 75 octets", () => {
    const ics = buildIcs({ uid: "b1", startAt: Date.UTC(2026, 11, 15, 8), endAt: Date.UTC(2026, 11, 15, 9), stamp: NOW, summary: "Манікюр, педикюр; гель", location: "вул. Саксаганського, 41, Київ" });
    expect(ics).toContain("SUMMARY:Манікюр\\, педикюр\\; гель");
    expect(ics).toContain("DTSTART:20261215T080000Z\r\nDTEND:20261215T090000Z");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    const long = foldIcsLine(`DESCRIPTION:${"ї".repeat(80)}`);
    for (const line of long.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("E18: something broke on the server", () => {
  it("the client gets only a code and a request id; the log has the same id and no secrets", async () => {
    const api = createTestApi();
    const user = { id: 9001, first_name: "Олена" };
    expect((await api.as(user)("GET", "/api/me")).status).toBe(200);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    api.t.sqlite.exec("alter table users rename to users_gone");
    const r = await api.as(user)("GET", "/api/me?secret=1", undefined, { "cf-ray": "ray-1" });
    expect(r).toMatchObject({ status: 500, body: { error: { code: "INTERNAL", details: { requestId: "ray-1" } } } });
    expect(JSON.stringify(r.body)).not.toMatch(/users|sql|table/i);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatchObject({ source: "api", kind: "GET /api/me", requestId: "ray-1" });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/tma |auth_date|secret=1/);
    log.mockRestore();
  });
});
