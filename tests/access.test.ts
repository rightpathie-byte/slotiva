// Access and isolation (08-quality §2.7): AC-10 (repositories scoped by tenantId), AC-01…06 and AC-08 (API).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { icsToken } from "../src/core/ics";
import { bookingBody, call, createTestApi, kyiv, LINK_SECRET, makeMember, MARYNA, NOW, OKSANA, productionSalon, signInitData } from "./helpers/api";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

const REPOS = join(__dirname, "../src/db/repos");

/**
 * Functions that FIND the tenant of a request, so they cannot take one. Keep this list short and explained.
 */
const TENANT_RESOLVERS = new Set([
  "findDemoTenantByOwner", // demo: the visitor's sandbox is looked up by their Telegram id
  "findProductionTenant", // production: the single salon
  "redeemInvite", // the invite token itself carries the tenant
  "findInvite", // the same
  "unansweredVisits", // cron, across salons: every returned booking carries its tenant
  "findPaymentByInvoice", // signed webhook: it names only the invoice, the payment carries the tenant
  "staleInvoices", // cron, across salons: every returned payment carries its tenant
  "openRefunds", // the same
  "findBookingForIcs", // signed .ics link: the HMAC of the booking id proves access, the booking carries the tenant
]);

/** users.ts: the GLOBAL users table (one row per Telegram user, no tenant_id) — keyed by tgId instead. */
const GLOBAL_FNS = new Set(["getUser", "syncUser", "countUsers", "setUserLang", "setBotBlocked", "setUserPhone",
  // payment_events: ids of webhooks already handled, no tenant data in it.
  "rememberEvent", "forgetEvent",
  // bot_state: what the bot waits for from a person, keyed by tgId; the booking in it is then read within the tenant.
  "awaitComment", "takeAwaited"]);

/** Tables without tenant_id, reached only through a parent of the tenant (06-architecture §6.1). */
const TENANT_TABLES = [
  "tenants",
  "memberships",
  "clients",
  "locations",
  "serviceCategories",
  "services",
  "masters",
  "workingHours",
  "breaks",
  "timeOff",
  "bookings",
  "payments",
  "reviews",
  "scheduledJobs",
  "invites",
  "demoOverrides",
];

interface ExportedFn {
  file: string;
  name: string;
  params: string[];
  body: string;
}

function exportedFunctions(): ExportedFn[] {
  const out: ExportedFn[] = [];
  for (const file of readdirSync(REPOS).filter((f) => f.endsWith(".ts"))) {
    const src = readFileSync(join(REPOS, file), "utf8");
    // Each exported function runs until the next top-level `export`.
    for (const chunk of src.split(/\n(?=export )/)) {
      const m = /^export (?:async )?function (\w+)(?:<[^>]*>)?\(([\s\S]*?)\)\s*(?::[^{]*)?\{/.exec(chunk);
      if (!m) continue;
      const params = m[2]!
        .split(/,(?![^{<(]*[}>)])/)
        .map((p) => p.trim().split(/[:=?]/)[0]!.trim())
        .filter(Boolean);
      out.push({ file, name: m[1]!, params, body: chunk.slice(m[0].length) });
    }
  }
  return out;
}

describe("AC-10: repositories require tenantId", () => {
  const fns = exportedFunctions().filter((f) => !GLOBAL_FNS.has(f.name));

  it("finds the repository functions", () => {
    expect(fns.length).toBeGreaterThan(20);
    expect(new Set(exportedFunctions().map((f) => f.file))).toEqual(new Set(["bookings.ts", "catalog.ts", "catalogEdit.ts", "clients.ts", "demo.ts", "invites.ts", "jobs.ts", "payments.ts", "reviews.ts", "tenants.ts", "users.ts"]));
  });

  it("every function takes (db, tenantId, …) — except the listed tenant resolvers", () => {
    // SQL builders without db (pieces of a caller's batch) take tenantId first.
    const scoped = (f: ExportedFn) => (f.params[0] === "db" && f.params[1] === "tenantId") || (f.params[0] === "tenantId" && !f.params.includes("db"));
    const bad = fns.filter((f) => !TENANT_RESOLVERS.has(f.name) && !scoped(f)).map((f) => `${f.file}: ${f.name}(${f.params.join(", ")})`);
    expect(bad).toEqual([]);
  });

  it("every function that touches a tenant table filters or writes by tenant", () => {
    const bad = fns
      .filter((f) => !TENANT_RESOLVERS.has(f.name))
      .filter((f) => TENANT_TABLES.some((t) => new RegExp(`\\b${t}\\b`).test(f.body)) || /\b(from|into|update)\s+\w+/i.test(f.body))
      .filter((f) => !/\btenantId\b|tenant_id/.test(f.body))
      .map((f) => `${f.file}: ${f.name}`);
    expect(bad).toEqual([]);
  });

  it("no raw SQL in repositories reads a tenant table without tenant_id", () => {
    const offenders: string[] = [];
    for (const f of fns) {
      for (const m of f.body.matchAll(/sql`([\s\S]*?)`/g)) {
        const text = m[1]!;
        if (/^\s*insert into tenants\b/i.test(text)) continue; // creates the tenant, its id is among the values
        const touches = /\b(from|into|update)\s+(bookings|payments|clients|services|masters|tenants|scheduled_jobs|time_off|working_hours|breaks|locations|service_categories)\b/i.test(text);
        if (touches && !/tenant_id|\bid = \$\{tenantId\}/.test(text)) offenders.push(`${f.file}: ${f.name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ── Stage 3: API access (AC-01…06, AC-08) ───────────────────────────────────


const OLGA = { id: 301, first_name: "Ольга", language_code: "uk" };
const PETRO = { id: 302, first_name: "Петро", language_code: "en" };
const NOW_SEC = Math.floor(NOW / 1000);

describe("AC-01: initData", () => {
  it("valid → 200", async () => {
    const api = createTestApi();
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `tma ${await signInitData(OLGA, NOW_SEC - 60)}` });
    expect(r.status).toBe(200);
    expect(r.body.me.tgId).toBe(OLGA.id);
  });

  it("forged hash (signed with another bot token) → 401 UNAUTHORIZED", async () => {
    const api = createTestApi();
    const forged = await signInitData(OLGA, NOW_SEC - 60, "999:other-token");
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `tma ${forged}` });
    expect(r).toMatchObject({ status: 401, body: { error: { code: "UNAUTHORIZED" } } });
  });

  it("user swapped after signing → 401 UNAUTHORIZED (the id comes only from verified initData)", async () => {
    const api = createTestApi();
    const signed = new URLSearchParams(await signInitData(OLGA, NOW_SEC - 60));
    signed.set("user", JSON.stringify({ ...OLGA, id: 777 }));
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `tma ${signed.toString()}` });
    expect(r.status).toBe(401);
  });

  it("older than 24 h → 401 INIT_DATA_EXPIRED (E16)", async () => {
    const api = createTestApi();
    const old = await signInitData(OLGA, NOW_SEC - 24 * 3600 - 1);
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `tma ${old}` });
    expect(r).toMatchObject({ status: 401, body: { error: { code: "INIT_DATA_EXPIRED" } } });
  });

  it("without `user` → 401 UNAUTHORIZED", async () => {
    const api = createTestApi();
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `tma ${await signInitData(null, NOW_SEC - 60)}` });
    expect(r).toMatchObject({ status: 401, body: { error: { code: "UNAUTHORIZED" } } });
  });
});

describe("AC-02: no Authorization header", () => {
  it.each(["/api/me", "/api/salon", "/api/bookings/my", "/api/admin/schedule", "/api/nope"])("GET %s → 401", async (path) => {
    const api = createTestApi();
    const r = await call(api.env, "GET", path);
    expect(r).toMatchObject({ status: 401, body: { error: { code: "UNAUTHORIZED" } } });
  });

  it("a wrong scheme (Bearer) → 401", async () => {
    const api = createTestApi();
    const r = await call(api.env, "GET", "/api/me", undefined, { Authorization: `Bearer ${await signInitData(OLGA, NOW_SEC - 60)}` });
    expect(r.status).toBe(401);
  });
});

describe("AC-03: a client has no access to /api/admin/* and /api/master/*", () => {
  it.each(["/api/admin/schedule", "/api/admin/settings", "/api/master/schedule?from=2026-12-14&to=2026-12-20"])("GET %s → 403", async (path) => {
    const api = createTestApi({ MODE: "production" });
    await productionSalon(api);
    const r = await api.as(OLGA)("GET", path);
    expect(r).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
  });

  it("an admin passes the admin guard", async () => {
    const api = createTestApi({ MODE: "production" });
    const tenant = await productionSalon(api);
    await makeMember(api, tenant.id, OLGA, "admin");
    expect((await api.as(OLGA)("GET", "/api/admin/schedule?from=2026-12-14&to=2026-12-14")).status).toBe(200);
  });

  it("INITIAL_ADMIN_IDS makes the first admin in production", async () => {
    const api = createTestApi({ MODE: "production", INITIAL_ADMIN_IDS: ` ${OLGA.id}, 5 ` });
    await productionSalon(api);
    expect((await api.as(OLGA)("GET", "/api/me")).body.me.roles.admin).toBe(true);
    expect((await api.as(PETRO)("GET", "/api/me")).body.me.roles.admin).toBe(false);
  });
});

describe("AC-04: a master sees only their own bookings", () => {
  it("Oksana's schedule has none of Maryna's bookings", async () => {
    const api = createTestApi({ MODE: "production" });
    const tenant = await productionSalon(api);
    await makeMember(api, tenant.id, OLGA, "master", OKSANA(tenant.id));
    const client = api.as({ id: 400, first_name: "Клієнт" });
    const day = "2026-12-15";
    expect((await client("POST", "/api/bookings", bookingBody(tenant.id, kyiv(day, "10:00")))).status).toBe(201);
    expect((await client("POST", "/api/bookings", bookingBody(tenant.id, kyiv(day, "15:00"), { master: MARYNA(tenant.id) }))).status).toBe(201);
    const r = await api.as(OLGA)("GET", `/api/master/schedule?from=${day}&to=${day}`);
    expect(r.status).toBe(200);
    expect(r.body.bookings).toHaveLength(1);
    expect(r.body.bookings[0].startAt).toBe(kyiv(day, "10:00"));
  });
});

describe("AC-05: sandbox A can't read or change sandbox B by a direct id", () => {
  it("another visitor's booking id → 404 everywhere", async () => {
    const api = createTestApi(); // demo: each visitor gets their own sandbox
    const a = api.as(OLGA);
    const b = api.as(PETRO);
    const meA = (await a("GET", "/api/me")).body.me;
    const salonA = await a("GET", "/api/salon");
    const svc = salonA.body.salon.services.find((s: { name: { en: string } }) => s.name.en === "Classic manicure").id as string;
    const oksanaA = salonA.body.salon.masters[0].id as string;
    const made = await a("POST", "/api/bookings", { services: [svc], master: oksanaA, startAt: kyiv("2026-12-15", "10:00"), name: "Оля", idempotencyKey: "ac05-key-1" });
    expect(made.status).toBe(201);
    const id = made.body.booking.id as string;

    expect((await b("GET", "/api/me")).body.me.salon).toEqual(meA.salon); // same preset, but…
    expect((await b("POST", `/api/bookings/${id}/cancel`)).status).toBe(404);
    expect((await b("POST", `/api/bookings/${id}/reschedule`, { startAt: kyiv("2026-12-15", "12:00") })).status).toBe(404);
    expect((await b("POST", `/api/bookings/${id}/review`, { rating: 1 })).status).toBe(404);
    expect((await b("GET", "/api/bookings/my?tab=upcoming")).body.bookings).toEqual([]);
    // …B can't even book on A's master: the id belongs to A's catalog.
    const cross = await b("POST", "/api/bookings", { services: [svc], master: oksanaA, startAt: kyiv("2026-12-15", "12:00"), name: "Петро", idempotencyKey: "ac05-key-2" });
    expect(cross).toMatchObject({ status: 422, body: { error: { code: "VALIDATION" } } });
    expect((await a("GET", `/api/bookings/my?tab=upcoming`)).body.bookings).toHaveLength(1);
  });
});

describe("AC-06: /api/demo/* in production", () => {
  it.each(["/api/demo/preset", "/api/demo/theme", "/api/demo/reset"])("POST %s → 404", async (path) => {
    const api = createTestApi({ MODE: "production" });
    const tenant = await productionSalon(api);
    await makeMember(api, tenant.id, OLGA, "admin"); // even an admin
    expect(await api.as(OLGA)("POST", path, {})).toMatchObject({ status: 404, body: { error: { code: "NOT_FOUND" } } });
  });
});

describe("AC-08: .ics link", () => {
  async function booked() {
    const api = createTestApi();
    const me = api.as(OLGA);
    const salon = (await me("GET", "/api/salon")).body.salon;
    const r = await me("POST", "/api/bookings", {
      services: [salon.services[0].id],
      master: salon.masters[0].id,
      startAt: kyiv("2026-12-15", "10:00"),
      name: "Оля",
      idempotencyKey: "ics-key-1",
    });
    return { api, booking: r.body.booking };
  }

  it("valid HMAC → text/calendar", async () => {
    const { api, booking } = await booked();
    expect(booking.icsUrl).toMatch(/^https:\/\/slotiva\.example\.workers\.dev\/ics\/[\w-]+\?t=[0-9a-f]{32}$/);
    const r = await call(api.env, "GET", new URL(booking.icsUrl).pathname + new URL(booking.icsUrl).search);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/calendar");
    expect(r.body).toContain("DTSTART:20261215T080000Z");
  });

  it.each([
    ["wrong token", "0".repeat(32)],
    ["no token", ""],
  ])("%s → 404", async (_n, t) => {
    const { api, booking } = await booked();
    const r = await call(api.env, "GET", `/ics/${booking.id}?t=${t}`);
    expect(r.status).toBe(404);
  });

  it("a token of another booking → 404", async () => {
    const { api, booking } = await booked();
    const r = await call(api.env, "GET", `/ics/${booking.id}?t=${await icsToken(LINK_SECRET, "other-id")}`);
    expect(r.status).toBe(404);
  });

  it("no LINK_SECRET on the server → no links and 404", async () => {
    const { api, booking } = await booked();
    const noSecret = { ...api.env, LINK_SECRET: undefined };
    const r = await call(noSecret, "GET", `/ics/${booking.id}?t=${await icsToken(LINK_SECRET, booking.id)}`);
    expect(r.status).toBe(404);
  });
});
