// Google Sheets export (A-10): connecting, one row per booking, retries, and that a failure never harms a booking.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock } from "../src/api/context";
import { clientNumber, maskPhone, spreadsheetId } from "../src/core/sheetRow";
import { forgetToken, serviceAccount } from "../src/integrations/sheets";
import { runScheduled } from "../src/scheduler";
import { retryDelayMin } from "../src/scheduler/jobs/sheets";
import { bookingBody, createTestApi, idemKey, kyiv, makeMember, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";
import { installFakeSheets, SA_EMAIL, SA_JSON, SA_PEM, type FakeSheets } from "./helpers/fakeSheets";
import { defaultTelegram } from "./helpers/setup";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const ANNA = { id: 201, first_name: "Анна" };
const FILE = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg";
const LINK = `https://docs.google.com/spreadsheets/d/${FILE}/edit?gid=0#gid=0`;

let google: FakeSheets;
beforeEach(() => {
  google = installFakeSheets();
  forgetToken();
});
afterEach(() => {
  google.restore();
  clock.now = () => NOW;
});

const tab = () => google.files.get(FILE)?.get("Slotiva") ?? [];
const jobs = async (api: TestApi) => (await api.t.db.query.scheduledJobs.findMany()).filter((j) => j.kind === "sheets_sync");

describe("production", () => {
  let api: TestApi;
  let tid: string;
  let admin: Caller;
  let client: Caller;

  beforeEach(async () => {
    api = createTestApi({ MODE: "production", GOOGLE_SA_KEY: SA_JSON });
    tid = (await productionSalon(api)).id;
    await makeMember(api, tid, ADMIN, "admin");
    admin = api.as(ADMIN);
    client = api.as(ANNA);
    google.files.set(FILE, new Map([["Аркуш1", [["моє"]]]]));
  });

  const connect = () => admin("POST", "/api/admin/sheets/connect", { link: LINK });
  const book = async (at: string, over: Record<string, unknown> = {}) => {
    const r = await client("POST", "/api/bookings", bookingBody(tid, kyiv("2026-12-15", at), over));
    expect(r.status).toBe(201);
    return r.body.booking as { id: string };
  };

  it("SH-01: connecting checks the Editor access, adds our own tab and leaves the others alone", async () => {
    expect((await admin("GET", "/api/admin/sheets")).body).toEqual({ serviceEmail: SA_EMAIL, url: null, shared: false, failing: 0 });
    const r = await connect();
    expect(r.status).toBe(200);
    expect(r.body.url).toContain(FILE);
    expect(tab()).toEqual([["ID", "Дата", "Час", "Клієнт", "Послуги", "Майстер", "Статус", "Сума, грн", "Оплачено, грн", "Телефон", "Джерело", "Створено"]]);
    // The long technical id is hidden: on a phone the date, time and client come first.
    expect(google.layout).toContainEqual({ updateDimensionProperties: { range: { sheetId: 77, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { hiddenByUser: true }, fields: "hiddenByUser" } });
    expect(google.files.get(FILE)?.get("Аркуш1")).toEqual([["моє"]]);
  });

  it("SH-01: no access, a wrong link, not an admin", async () => {
    google.files.clear();
    const denied = await connect();
    expect([denied.status, denied.body.error.code]).toEqual([422, "SHEETS_NO_ACCESS"]);
    expect((await admin("POST", "/api/admin/sheets/connect", { link: "https://example.com/x" })).body.error.code).toBe("VALIDATION");
    expect((await client("POST", "/api/admin/sheets/connect", { link: LINK })).status).toBe(403);
    expect((await admin("GET", "/api/admin/sheets")).body.url).toBeNull();
  });

  it("SH-02: a booking becomes a row within a minute; changes update the same row", async () => {
    await connect();
    const first = await book("11:00", { name: "=1+1" });
    const second = await book("15:00", { name: "=1+1" });
    expect(tab()).toHaveLength(1); // nothing is written inside the user's request
    await runScheduled(api.env, NOW + MIN);
    expect(tab()).toHaveLength(3);
    const row = tab().find((r) => r[0] === first.id) as (string | number)[];
    expect(row.slice(1, 7)).toEqual(["2026-12-15", "11:00", "=1+1", "Манікюр класичний", "Оксана Коваль", "Підтверджено"]);
    expect(row.slice(8)).toEqual([0, "", "Telegram", "2026-12-14 08:00"]);
    expect(typeof row[7]).toBe("number");

    expect((await client("POST", `/api/bookings/${first.id}/cancel`)).status).toBe(200);
    await client("POST", `/api/bookings/${second.id}/reschedule`, { startAt: kyiv("2026-12-16", "12:00") });
    await runScheduled(api.env, NOW + 2 * MIN);
    expect(tab()).toHaveLength(3);
    expect(tab().find((r) => r[0] === first.id)?.[6]).toBe("Скасував клієнт");
    expect(tab().find((r) => r[0] === second.id)?.slice(1, 3)).toEqual(["2026-12-16", "12:00"]);
    expect((await jobs(api)).every((j) => j.status === "done")).toBe(true);

    google.calls.length = 0;
    await runScheduled(api.env, NOW + 3 * MIN);
    expect(google.calls).toEqual([]); // nothing changed → Google is not called
  });

  it("SH-02: admin actions are exported too (manual booking, arrived)", async () => {
    await connect();
    const r = await admin("POST", "/api/admin/bookings", {
      services: [SVC(tid, "manicure-classic")],
      master: OKSANA(tid),
      startAt: kyiv("2026-12-14", "10:00"),
      client: { name: "Ірина", phone: "+380501112233" },
      idempotencyKey: idemKey(),
    });
    expect(r.status).toBe(201);
    clock.now = () => kyiv("2026-12-14", "12:00");
    expect((await admin("POST", `/api/admin/bookings/${r.body.booking.id}/arrived`, { version: 1 })).status).toBe(200);
    await runScheduled(api.env, clock.now());
    expect(tab()).toHaveLength(2);
    expect(tab()[1]).toEqual(expect.arrayContaining(["Ірина", "+380501112233", "Відбувся", "Телефон"]));
  });

  it("SH-03: the access token is requested once, whatever the number of rows", async () => {
    await connect();
    await book("11:00");
    await book("15:00");
    await runScheduled(api.env, NOW + MIN);
    expect(google.calls.filter((c) => c === "POST token")).toHaveLength(1);
    expect(google.calls.slice(-3)).toEqual(["GET read", "GET open", "POST append"]);
  });

  it("SH-04: an outage does not touch the booking; retries after 1/5/30 min; one message; recovers by itself", async () => {
    await connect();
    google.failWith = 503;
    const a = await book("11:00");
    const b = await book("15:00");
    defaultTelegram().calls.length = 0;
    const told = () => defaultTelegram().calls.filter((c) => c.method === "sendMessage" && String(c.body.text).includes("Google Sheets"));

    let now = NOW + MIN;
    for (const wait of [1, 5, 30, 30]) {
      await runScheduled(api.env, now);
      expect((await jobs(api)).map((j) => j.runAt)).toEqual([now + wait * MIN, now + wait * MIN]);
      expect(told()).toHaveLength(0);
      now += wait * MIN;
    }
    await runScheduled(api.env, now); // the 5th failure
    expect(told()).toHaveLength(1);
    expect(told()[0]?.body.chat_id).toBe(ADMIN.id);
    expect((await admin("GET", "/api/admin/sheets")).body.failing).toBe(2);
    expect((await client("GET", "/api/bookings/my?tab=upcoming")).body.bookings).toHaveLength(2);

    now += 60 * MIN;
    await runScheduled(api.env, now); // hourly, silent
    expect(told()).toHaveLength(1);

    google.failWith = null;
    now += 60 * MIN;
    await runScheduled(api.env, now);
    expect(tab().map((r) => r[0]).sort()).toEqual(["ID", a.id, b.id].sort());
    expect((await admin("GET", "/api/admin/sheets")).body.failing).toBe(0);
  });

  it("SH-04: gives up after a day, starts again when the spreadsheet is connected anew", async () => {
    expect([1, 2, 3, 4, 5, 28].map(retryDelayMin)).toEqual([1, 5, 30, 30, 60, 60]);
    expect(retryDelayMin(29)).toBeNull();
    await connect();
    google.failWith = 403;
    await book("11:00");
    let now = NOW + MIN;
    for (let i = 1; i <= 29; i++) {
      await runScheduled(api.env, now);
      now += (retryDelayMin(i) ?? 0) * MIN;
    }
    expect((await jobs(api))[0]).toMatchObject({ status: "failed", attempts: 29 });
    google.failWith = null;
    expect((await connect()).body.failing).toBe(0);
    await runScheduled(api.env, now);
    expect(tab()).toHaveLength(2);
  });

  it("SH-05: a change during the export is exported again; a repeated append makes no duplicate", async () => {
    await connect();
    const a = await book("11:00");
    google.onWrite = async () => {
      google.onWrite = null;
      clock.now = () => NOW + MIN + 1;
      await client("POST", `/api/bookings/${a.id}/cancel`);
    };
    await runScheduled(api.env, NOW + MIN);
    expect((await jobs(api))[0]?.status).toBe("pending");
    await runScheduled(api.env, NOW + 2 * MIN);
    expect(tab()).toHaveLength(2);
    expect(tab()[1]?.[6]).toBe("Скасував клієнт");
  });

  it("SH-05: a deleted tab is created again", async () => {
    await connect();
    google.files.get(FILE)?.delete("Slotiva");
    await book("11:00");
    await runScheduled(api.env, NOW + MIN);
    expect(tab()).toHaveLength(2);
    expect(tab()[0]?.[0]).toBe("ID");
  });

  it("no spreadsheet connected → no jobs", async () => {
    await book("11:00");
    expect(await jobs(api)).toEqual([]);
  });
});

describe("demo", () => {
  it("SH-06: one shared spreadsheet without names, phones or the visitor's own texts; it can't be changed", async () => {
    google.files.set(FILE, new Map());
    const api = createTestApi({ GOOGLE_SA_KEY: SA_JSON, DEMO_SHEET_ID: FILE });
    const visitor = api.as({ id: 777, first_name: "Секретне" });
    const me = await visitor("GET", "/api/me");
    expect(me.status).toBe(200);
    const tid = (await api.t.db.query.tenants.findMany())[0]?.id as string;
    const r = await visitor("POST", "/api/bookings", bookingBody(tid, 0, { startAt: await freeSlot(visitor, tid), name: "Секретне Ім'я" }));
    expect(r.status).toBe(201);
    await runScheduled(api.env, NOW + MIN);
    const row = tab()[1] as (string | number)[];
    expect(row[0]).toBe(r.body.booking.id);
    expect(row[3]).toMatch(/^Клієнт #\d{4}$/);
    expect(JSON.stringify(tab())).not.toContain("Секретне");

    const info = await visitor("GET", "/api/admin/sheets");
    expect(info.body).toMatchObject({ shared: true, failing: 0 });
    expect((await visitor("POST", "/api/admin/sheets/connect", { link: LINK })).status).toBe(403);
  });
});

async function freeSlot(call: Caller, tid: string): Promise<number> {
  for (const date of ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]) {
    const r = await call("GET", `/api/slots?services=${SVC(tid, "manicure-classic")}&master=${OKSANA(tid)}&date=${date}`);
    const first = [...r.body.morning, ...r.body.afternoon, ...r.body.evening][0] as { startAt: number } | undefined;
    if (first) return first.startAt;
  }
  throw new Error("no free slot");
}

describe("SH-07: helpers", () => {
  it("the key is accepted as the JSON file or as the bare private key", () => {
    expect(serviceAccount({ GOOGLE_SA_KEY: `﻿${SA_JSON}\r\n` })).toEqual({ email: SA_EMAIL, pem: SA_PEM });
    expect(serviceAccount({ GOOGLE_SA_KEY: SA_PEM, GOOGLE_SA_EMAIL: SA_EMAIL })).toEqual({ email: SA_EMAIL, pem: SA_PEM.trim() });
    expect(serviceAccount({ GOOGLE_SA_KEY: SA_PEM })).toBeNull();
    expect(serviceAccount({ GOOGLE_SA_KEY: "{broken" })).toBeNull();
    expect(serviceAccount({})).toBeNull();
  });

  it("links, client numbers and phone masks", () => {
    expect(spreadsheetId(LINK)).toBe(FILE);
    expect(spreadsheetId(`docs.google.com/spreadsheets/u/0/d/${FILE}`)).toBe(FILE);
    expect(spreadsheetId(FILE)).toBe(FILE);
    expect(spreadsheetId(`https://evil.example/spreadsheets/d/${FILE}`)).toBeNull();
    expect(clientNumber("abc")).toBe(clientNumber("abc"));
    expect(maskPhone("+380501234567")).toBe("+380 ** *** ** **");
    expect(maskPhone("+48123456789")).not.toMatch(/\d/);
    expect(maskPhone(null)).toBe("");
  });
});
