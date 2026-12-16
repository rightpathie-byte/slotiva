// Admin and master API (06-architecture §7.3–7.4; 08-quality AD-*, AC-04, AC-07, OV-08, RU-01, RU-06).
import { beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/api/context";
import { getClient } from "../src/db/repos/clients";
import { updateTenantSettings } from "../src/db/repos/tenants";
import { DEFAULT_SETTINGS } from "../shared/types";
import { bookingBody, call, createTestApi, H, idemKey, kyiv, makeMember, MARYNA, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

const TUE = "2026-12-15";
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const OKSANA_TG = { id: 302, first_name: "Оксана", language_code: "uk" };
const STRANGER = { id: 999, first_name: "Хтось", language_code: "uk" };

let api: TestApi;
let tid: string;
let admin: Caller;
let client: Caller;

beforeEach(async () => {
  api = createTestApi({ MODE: "production" });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  await makeMember(api, tid, OKSANA_TG, "master", OKSANA(tid));
  admin = api.as(ADMIN);
  client = api.as(ANNA);
  defaultTelegram().calls.length = 0;
});

async function book(at = kyiv(TUE, "11:00"), over: Record<string, unknown> = {}) {
  const r = await client("POST", "/api/bookings", bookingBody(tid, at, over));
  expect(r.status).toBe(201);
  return r.body.booking as { id: string; startAt: number; endAt: number };
}

async function version(id: string): Promise<number> {
  return (api.t.sqlite.prepare("select version from bookings where id = ?").get(id) as { version: number }).version;
}

const sentTexts = (chatId: number) =>
  defaultTelegram()
    .calls.filter((c) => isMessage(c) && Number(c.body.chat_id) === chatId)
    .map(shown);

describe("AD-01: schedule", () => {
  it("bookings, masters, weekly hours and blocked time of the period", async () => {
    const b = await book();
    const r = await admin("GET", `/api/admin/schedule?from=${TUE}&to=${TUE}`);
    expect(r.status).toBe(200);
    expect(r.body.bookings).toHaveLength(1);
    expect(r.body.bookings[0]).toMatchObject({ id: b.id, clientName: "Олена", status: "confirmed", synthetic: false, version: 1 });
    expect(r.body.bookings[0].items[0].name.uk).toBeTruthy();
    expect(r.body.masters.map((m: { id: string }) => m.id)).toContain(OKSANA(tid));
    expect(r.body.hours.length).toBeGreaterThan(0);
    expect(r.body.timeOff).toEqual([]);
  });

  it("more than 31 days or reversed dates → 422", async () => {
    expect((await admin("GET", "/api/admin/schedule?from=2026-12-01&to=2027-02-01")).status).toBe(422);
    expect((await admin("GET", "/api/admin/schedule?from=2026-12-15&to=2026-12-14")).status).toBe(422);
  });
});

describe("AD-02: booking card", () => {
  it("client with counters and history", async () => {
    const first = await book(kyiv(TUE, "11:00"));
    const second = await book(kyiv(TUE, "15:00"));
    const r = await admin("GET", `/api/admin/bookings/${second.id}`);
    expect(r.status).toBe(200);
    expect(r.body.client).toMatchObject({ name: "Олена", hasTelegram: true, visits: 0, noShows: 0, blocked: false });
    expect(r.body.history.map((h: { id: string }) => h.id)).toEqual([first.id]);
    expect(r.body.booking.paymentMode).toBe("onsite");
    expect((await admin("GET", "/api/admin/bookings/nope")).status).toBe(404);
  });
});

describe("AD-03: arrived / no-show (E3)", () => {
  it("not before the visit starts; no-show counts, a wrong mark can be switched back", async () => {
    const b = await book();
    expect((await admin("POST", `/api/admin/bookings/${b.id}/no-show`, { version: 1 })).status).toBe(422);

    clock.now = () => b.startAt + 10 * MIN;
    const ns = await admin("POST", `/api/admin/bookings/${b.id}/no-show`, { version: 1 });
    expect(ns.status).toBe(200);
    expect(ns.body).toMatchObject({ booking: { status: "no_show", version: 2 }, noShows: 1 });

    const back = await admin("POST", `/api/admin/bookings/${b.id}/arrived`, { version: 2 });
    expect(back.body).toMatchObject({ booking: { status: "completed", version: 3 }, noShows: 0 });
    clock.now = () => NOW;
  });
});

describe("OV-08 / E21: an action with an old version", () => {
  it("→ 409 VERSION_CONFLICT, nothing changes", async () => {
    const b = await book();
    expect((await client("POST", `/api/bookings/${b.id}/reschedule`, { startAt: kyiv(TUE, "13:00") })).status).toBe(200);
    const r = await admin("POST", `/api/admin/bookings/${b.id}/cancel`, { version: 1 });
    expect(r).toMatchObject({ status: 409, body: { error: { code: "VERSION_CONFLICT" } } });
    expect(await version(b.id)).toBe(2);
  });
});

describe("AD-04: the salon cancels (RU-06)", () => {
  it("cancelled_salon, the client gets MSG-CANCELLED-BY-SALON, the acting admin gets nothing", async () => {
    const b = await book();
    defaultTelegram().calls.length = 0;
    const r = await admin("POST", `/api/admin/bookings/${b.id}/cancel`, { version: 1 });
    expect(r.status).toBe(200);
    expect(r.body.booking.status).toBe("cancelled_salon");
    expect(sentTexts(ANNA.id)).toEqual([expect.stringMatching(/^На жаль, салон скасував ваш запис\nвт, 15 грудня, 11:00–[^]+\nОберіть інший час — будемо раді вас бачити\.$/)]);
    expect(sentTexts(ADMIN.id)).toEqual([]);
    expect(sentTexts(OKSANA_TG.id)[0]).toMatch(/^❌ Скасовано: Олена/);
    // a past visit can't be cancelled
    const old = await book(kyiv(TUE, "15:00"));
    clock.now = () => old.startAt + MIN;
    expect((await admin("POST", `/api/admin/bookings/${old.id}/cancel`, { version: 1 })).status).toBe(422);
    clock.now = () => NOW;
  });
});

describe("AD-05: the admin moves a booking", () => {
  it("after the client's deadline, to another master; overlap → 409 OVERLAP with the other client", async () => {
    const b = await book(kyiv(TUE, "11:00"));
    clock.now = () => b.startAt - 2 * H; // client deadline (24 h) passed
    const moved = await admin("POST", `/api/admin/bookings/${b.id}/reschedule`, { version: 1, startAt: kyiv(TUE, "16:00"), master: MARYNA(tid) });
    expect(moved.status).toBe(200);
    expect(moved.body.booking).toMatchObject({ masterId: MARYNA(tid), startAt: kyiv(TUE, "16:00"), version: 2 });
    clock.now = () => NOW;

    const other = await api.as({ id: 205, first_name: "Іра" })("POST", "/api/bookings", bookingBody(tid, kyiv(TUE, "11:00"), { name: "Іра" }));
    expect(other.status).toBe(201);
    const clash = await admin("POST", `/api/admin/bookings/${b.id}/reschedule`, { version: 2, startAt: kyiv(TUE, "11:30"), master: OKSANA(tid) });
    expect(clash).toMatchObject({ status: 409, body: { error: { code: "OVERLAP", details: { client: "Іра", startAt: kyiv(TUE, "11:00") } } } });
  });
});

describe("AD-06: manual booking (A-03)", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    client: { name: "Марта", phone: "+380 67 123 45 67" },
    services: [SVC(tid, "manicure-classic")],
    master: OKSANA(tid),
    startAt: kyiv(TUE, "12:30"),
    idempotencyKey: idemKey(),
    ...over,
  });

  it("a phone client: created, source phone, confirmed, no Telegram message to anyone but the master", async () => {
    const r = await admin("POST", "/api/admin/bookings", body());
    expect(r.status).toBe(201);
    expect(r.body.booking).toMatchObject({ status: "confirmed", source: "phone", clientName: "Марта", clientPhone: "+380671234567" });
    expect(sentTexts(ADMIN.id)).toEqual([]);
    expect(sentTexts(OKSANA_TG.id)[0]).toMatch(/^🆕 До вас записалися: Марта/);
    // the same phone again → the same client
    const again = await admin("POST", "/api/admin/bookings", body({ startAt: kyiv(TUE, "16:00"), client: { name: "Марта К.", phone: "0671234567" } }));
    expect(again.body.booking.clientId).toBe(r.body.booking.clientId);
  });

  it("not in the master's hours → OUT_OF_HOURS; on a booking → OVERLAP; free time not on the grid is fine", async () => {
    expect((await admin("POST", "/api/admin/bookings", body({ startAt: kyiv(TUE, "06:00") }))).body.error.code).toBe("OUT_OF_HOURS");
    await book(kyiv(TUE, "11:00"));
    const clash = await admin("POST", "/api/admin/bookings", body({ startAt: kyiv(TUE, "11:30") }));
    expect(clash).toMatchObject({ status: 409, body: { error: { code: "OVERLAP", details: { client: "Олена" } } } });
    expect((await admin("POST", "/api/admin/bookings", body({ startAt: kyiv(TUE, "14:35") }))).status).toBe(201);
  });

  it("RU-01: the admin books over the client's active limit and for a blocked client", async () => {
    for (const time of ["10:00", "12:00", "15:00"]) await book(kyiv("2026-12-16", time));
    const me = (await client("GET", "/api/me")).body.me;
    expect(me.roles.admin).toBe(false);
    const clientId = (api.t.sqlite.prepare("select id from clients where tg_id = ?").get(ANNA.id) as { id: string }).id;
    api.t.sqlite.prepare("update clients set blocked = 1 where id = ?").run(clientId);
    const r = await admin("POST", "/api/admin/bookings", body({ client: { id: clientId }, startAt: kyiv("2026-12-17", "12:00") }));
    expect(r.status).toBe(201);
    expect(r.body.booking.source).toBe("telegram");
    expect((await getClient(api.t.db, tid, clientId))?.blocked).toBe(true);
  });

  it("E7: the same key again → the same booking, not OVERLAP; a refused booking leaves no new client", async () => {
    const b = body();
    const first = await admin("POST", "/api/admin/bookings", b);
    const again = await admin("POST", "/api/admin/bookings", b);
    expect(again.status).toBe(200);
    expect(again.body.booking.id).toBe(first.body.booking.id);
    expect((await admin("POST", "/api/admin/bookings", body({ client: { name: "Зайва", phone: "0509998877" } }))).status).toBe(409);
    expect((await admin("GET", "/api/admin/clients?q=Зайва")).body.clients).toEqual([]);
  });

  it("search by name or phone digits", async () => {
    await admin("POST", "/api/admin/bookings", body());
    expect((await admin("GET", "/api/admin/clients?q=мар")).body.clients.map((c: { name: string }) => c.name)).toEqual(["Марта"]);
    expect((await admin("GET", "/api/admin/clients?q=4567")).body.clients).toHaveLength(1);
    expect((await admin("GET", "/api/admin/clients?q=zzz")).body.clients).toHaveLength(0);
  });
});

describe("AD-07: block time (A-04)", () => {
  it("the slots disappear for clients; a period with bookings → 409 HAS_BOOKINGS {n}; delete opens it again", async () => {
    const slotsAt = async () => {
      const q = `date=${TUE}&services=${encodeURIComponent(SVC(tid, "manicure-classic"))}&master=${encodeURIComponent(OKSANA(tid))}`;
      const r = await client("GET", `/api/slots?${q}`);
      return [...r.body.morning, ...r.body.afternoon, ...r.body.evening].map((s: { startAt: number }) => s.startAt);
    };
    expect(await slotsAt()).toContain(kyiv(TUE, "15:00"));
    const made = await admin("POST", `/api/admin/masters/${encodeURIComponent(OKSANA(tid))}/time-off`, { startAt: kyiv(TUE, "13:00"), endAt: kyiv(TUE, "16:00"), note: "Навчання" });
    expect(made.status).toBe(201);
    expect(made.body.timeOff).toMatchObject({ kind: "blocked", note: "Навчання" });
    expect(await slotsAt()).not.toContain(kyiv(TUE, "15:00"));
    expect((await admin("GET", `/api/admin/schedule?from=${TUE}&to=${TUE}`)).body.timeOff).toHaveLength(1);

    await book(kyiv(TUE, "10:00"));
    const busy = await admin("POST", `/api/admin/masters/${encodeURIComponent(OKSANA(tid))}/time-off`, { startAt: kyiv(TUE, "10:00"), endAt: kyiv(TUE, "12:00") });
    expect(busy).toMatchObject({ status: 409, body: { error: { code: "HAS_BOOKINGS", details: { n: 1 } } } });

    const del = await admin("DELETE", `/api/admin/masters/${encodeURIComponent(OKSANA(tid))}/time-off/${made.body.timeOff.id}`);
    expect(del.status).toBe(200);
    expect(await slotsAt()).toContain(kyiv(TUE, "15:00"));
  });
});

describe("AC-04: a master acts only on their own bookings", () => {
  it("arrived on Oksana's booking works, on Maryna's → 404", async () => {
    const mine = await book(kyiv(TUE, "11:00"));
    const hers = await book(kyiv(TUE, "11:00"), { master: MARYNA(tid) });
    clock.now = () => kyiv(TUE, "11:30");
    const master = api.as(OKSANA_TG);
    expect((await master("POST", `/api/master/bookings/${mine.id}/arrived`, { version: 1 })).body.booking.status).toBe("completed");
    expect((await master("POST", `/api/master/bookings/${hers.id}/arrived`, { version: 1 })).status).toBe(404);
    expect((await master("POST", `/api/admin/bookings/${hers.id}/arrived`, { version: 1 })).status).toBe(403);
    clock.now = () => NOW;
  });
});

// ── Bot: invites and the Approve / Decline buttons ──────────────────────────

let updateId = 0;
async function startPayload(from: { id: number; first_name: string }, text: string) {
  const length = text.split(" ")[0]?.length ?? 0;
  const update = {
    update_id: ++updateId,
    message: { message_id: updateId, date: 0, chat: { id: from.id, type: "private" }, from: { is_bot: false, ...from }, text, entities: [{ type: "bot_command", offset: 0, length }] },
  };
  return call(api.env, "POST", "/bot/webhook", update, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" });
}
async function pressButton(from: { id: number; first_name: string }, data: string) {
  const update = {
    update_id: ++updateId,
    callback_query: { id: `cb${updateId}`, from: { is_bot: false, ...from }, chat_instance: "x", data, message: { message_id: 7, date: 0, chat: { id: from.id, type: "private" }, text: "…" } },
  };
  return call(api.env, "POST", "/bot/webhook", update, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" });
}

describe("AC-07: invites", () => {
  it("master invite: one use, gives the master role; used again → «no longer valid»", async () => {
    const inv = await admin("POST", `/api/admin/masters/${encodeURIComponent(MARYNA(tid))}/invite`);
    expect(inv.status).toBe(201);
    expect(inv.body.expiresAt).toBe(NOW + 7 * 24 * H);
    const payload = new URL(inv.body.link).searchParams.get("start") as string;
    expect(payload).toMatch(/^inv_m_/);

    const NEW = { id: 501, first_name: "Марина", language_code: "uk" };
    expect((await api.as(NEW)("GET", "/api/me")).body.me.roles.masterId).toBe(null);
    await startPayload(NEW, `/start ${payload}`);
    expect(sentTexts(NEW.id).at(-1)).toMatch(/^Вітаємо, Марина .+! Тепер ви бачите свій розклад у /);
    expect((await api.as(NEW)("GET", "/api/me")).body.me.roles.masterId).toBe(MARYNA(tid));

    await startPayload(STRANGER, `/start ${payload}`);
    expect(sentTexts(STRANGER.id).at(-1)).toBe("Посилання вже не дійсне. Попросіть адміністратора надіслати нове.");
    expect((await api.as(STRANGER)("GET", "/api/me")).body.me.roles.masterId).toBe(null);
  });

  it("expired after 7 days; an admin invite gives the admin role", async () => {
    const late = await admin("POST", "/api/admin/admins/invite");
    const payload = new URL(late.body.link).searchParams.get("start") as string;
    expect(payload).toMatch(/^inv_a_/);
    clock.now = () => NOW + 7 * 24 * H + 1;
    await startPayload(STRANGER, `/start ${payload}`);
    expect(sentTexts(STRANGER.id).at(-1)).toBe("Посилання вже не дійсне. Попросіть адміністратора надіслати нове.");
    clock.now = () => NOW;

    const ok = await admin("POST", "/api/admin/admins/invite");
    await startPayload(STRANGER, `/start ${new URL(ok.body.link).searchParams.get("start")}`);
    expect(sentTexts(STRANGER.id).at(-1)).toMatch(/^Вітаємо! Тепер ви адміністратор /);
    expect((await api.as(STRANGER)("GET", `/api/admin/schedule?from=${TUE}&to=${TUE}`)).status).toBe(200);
  });

  it("demo: an invite works only for the sandbox's owner", async () => {
    api = createTestApi();
    const owner = api.as(ADMIN);
    await owner("GET", "/api/me");
    const link = async () => new URL((await owner("POST", "/api/admin/admins/invite")).body.link).searchParams.get("start");
    await startPayload(STRANGER, `/start ${await link()}`);
    expect(sentTexts(STRANGER.id).at(-1)).toMatch(/^This link is no longer valid|^Посилання вже не дійсне/);
    await startPayload(ADMIN, `/start ${await link()}`);
    expect(sentTexts(ADMIN.id).at(-1)).toMatch(/^Welcome!|^Вітаємо!/);
  });

  it("only admins can make invites", async () => {
    expect((await client("POST", "/api/admin/admins/invite")).status).toBe(403);
  });
});

describe("AD-08: Approve / Decline buttons in the bot", () => {
  beforeEach(async () => {
    await updateTenantSettings(api.t.db, tid, { ...DEFAULT_SETTINGS, manualApproval: true });
  });

  it("Approve → confirmed, the client gets MSG-BOOKED; a second press → «already changed»", async () => {
    const b = await book();
    defaultTelegram().calls.length = 0;
    await pressButton(ADMIN, `adm:approve:${b.id}`);
    expect((await admin("GET", `/api/admin/bookings/${b.id}`)).body.booking.status).toBe("confirmed");
    expect(sentTexts(ANNA.id)[0]).toContain("✅ Ви записані в ");
    const answers = defaultTelegram().calls.filter((c) => c.method === "answerCallbackQuery").map((c) => c.body.text);
    expect(answers).toEqual(["Підтверджено"]);
    await pressButton(ADMIN, `adm:approve:${b.id}`);
    expect(defaultTelegram().calls.filter((c) => c.method === "answerCallbackQuery").at(-1)?.body.text).toBe("Запис уже змінено, відкрийте його в адмінці.");
  });

  it("Decline → cancelled_salon and the decline message; a non-admin's press changes nothing", async () => {
    const b = await book();
    await pressButton(STRANGER, `adm:decline:${b.id}`);
    expect(await version(b.id)).toBe(1);
    defaultTelegram().calls.length = 0;
    await pressButton(ADMIN, `adm:decline:${b.id}`);
    expect((await admin("GET", `/api/admin/bookings/${b.id}`)).body.booking.status).toBe("cancelled_salon");
    expect(sentTexts(ANNA.id)[0]).toMatch(/^На жаль, салон не зможе прийняти вас\nвт, 15 грудня, 11:00–[^]+\nОберіть інший час\.$/);
  });

  it("approve / decline through the API need pending_approval", async () => {
    const b = await book();
    expect((await admin("POST", `/api/admin/bookings/${b.id}/approve`, { version: 1 })).body.booking.status).toBe("confirmed");
    expect((await admin("POST", `/api/admin/bookings/${b.id}/decline`, { version: 2 })).status).toBe(422);
  });
});
