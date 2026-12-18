// Stage 6 part B: services, masters, weekly hours, «Майстер не може працювати», client card, English address
// (06-architecture §7.3; 04-flows F-A5…F-A8, F-A12, E2, E10, E20; 08-quality AD-14…AD-21).
import { beforeEach, describe, expect, it } from "vitest";
import { outsideNewWeek, weekIssue } from "../src/core/hours";
import { clock } from "../src/api/context";
import { bookingBody, call, createTestApi, H, idemKey, kyiv, makeMember, MARYNA, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

const TUE = "2026-12-15";
const WED = "2026-12-16";
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const BEN = { id: 202, first_name: "Ben", language_code: "en" };
const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const OKSANA_TG = { id: 302, first_name: "Оксана", language_code: "uk" };
const MARYNA_TG = { id: 303, first_name: "Марина", language_code: "uk" };

let api: TestApi;
let tid: string;
let admin: Caller;

beforeEach(async () => {
  api = createTestApi({ MODE: "production" });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  await makeMember(api, tid, OKSANA_TG, "master", OKSANA(tid));
  await makeMember(api, tid, MARYNA_TG, "master", MARYNA(tid));
  admin = api.as(ADMIN);
  defaultTelegram().calls.length = 0;
});

const enc = encodeURIComponent;
async function book(startAt: number, who = ANNA, over: Record<string, unknown> = {}) {
  const r = await api.as(who)("POST", "/api/bookings", bookingBody(tid, startAt, over));
  expect(r.status).toBe(201);
  return r.body.booking as { id: string; startAt: number; endAt: number };
}
interface Msg {
  text: string;
  buttons: { text: string; callback_data?: string; web_app?: { url: string } }[];
}
const sent = (chatId: number): Msg[] =>
  defaultTelegram()
    .calls.filter((c) => isMessage(c) && Number(c.body.chat_id) === chatId)
    .map((c) => ({ text: shown(c), buttons: ((c.body.reply_markup as { inline_keyboard?: Msg["buttons"][] } | undefined)?.inline_keyboard ?? []).flat() }));
const one = <T,>(sql: string, ...args: (string | number)[]) => api.t.sqlite.prepare(sql).get(...args) as T;

const SERVICE = { nameUk: "Парафін", nameEn: "", priceMinor: 25_000, durationMin: 30, paymentMode: "inherit", icon: "hand", visible: true };

describe("AD-14: services (A-05)", () => {
  it("create, edit, hide, order; an empty English name takes the Ukrainian one", async () => {
    const before = (await admin("GET", "/api/admin/catalog")).body;
    expect(before.icons.length).toBeGreaterThan(2);
    const categoryId = before.categories[0].id;
    const created = await admin("POST", "/api/admin/services", { ...SERVICE, categoryId });
    expect(created.status).toBe(201);
    const id = created.body.id;
    const find = (cat: { services: { id: string }[] }) => cat.services.find((s) => s.id === id);
    expect(find(created.body.catalog)).toMatchObject({ name: { uk: "Парафін", en: "Парафін" }, priceMinor: 25_000, visible: true });

    const hidden = await admin("PATCH", `/api/admin/services/${id}`, { ...SERVICE, categoryId, nameEn: "Paraffin", visible: false });
    expect(find(hidden.body.catalog)).toMatchObject({ name: { en: "Paraffin" }, visible: false });
    const salon = (await api.as(ANNA)("GET", "/api/salon")).body.salon;
    expect(salon.services.some((s: { id: string }) => s.id === id)).toBe(false);

    const ids = [id, ...before.services.map((s: { id: string }) => s.id)];
    const ordered = await admin("PUT", "/api/admin/services/order", { ids });
    expect(ordered.body.services.map((s: { id: string }) => s.id)).toEqual(ids);
  });

  it("bad input → 422: duration step, unknown category, negative price", async () => {
    const categoryId = (await admin("GET", "/api/admin/catalog")).body.categories[0].id;
    for (const bad of [{ durationMin: 20 }, { categoryId: "nope" }, { priceMinor: -1 }, { nameUk: " " }, { icon: "<b>" }]) {
      expect((await admin("POST", "/api/admin/services", { ...SERVICE, categoryId, ...bad })).status).toBe(422);
    }
    expect((await admin("PATCH", "/api/admin/services/nope", { ...SERVICE, categoryId })).status).toBe(404);
  });

  it("a new price does not change bookings already made (E9)", async () => {
    const b = await book(kyiv(TUE, "11:00"));
    const cat = (await admin("GET", "/api/admin/catalog")).body;
    const s = cat.services.find((x: { id: string }) => x.id === SVC(tid, "manicure-classic"));
    const body = { categoryId: s.categoryId, nameUk: s.name.uk, nameEn: s.name.en, priceMinor: 999_900, durationMin: s.durationMin, paymentMode: s.paymentMode, icon: s.icon, visible: true };
    expect((await admin("PATCH", `/api/admin/services/${enc(s.id)}`, body)).status).toBe(200);
    expect(one<{ total_minor: number }>("select total_minor from bookings where id = ?", b.id).total_minor).toBe(s.priceMinor);
  });

  it("E10: with future bookings it can be hidden but not deleted; without them it is deleted", async () => {
    await book(kyiv(TUE, "11:00"));
    const id = enc(SVC(tid, "manicure-classic"));
    expect((await admin("GET", `/api/admin/services/${id}/upcoming`)).body).toEqual({ n: 1 });
    const no = await admin("DELETE", `/api/admin/services/${id}`);
    expect(no.status).toBe(409);
    expect(no.body.error).toEqual({ code: "HAS_BOOKINGS", details: { n: 1 } });
    clock.now = () => NOW + 3 * 24 * H;
    const yes = await admin("DELETE", `/api/admin/services/${id}`);
    expect(yes.status).toBe(200);
    expect(yes.body.catalog.services.some((s: { id: string }) => s.id === SVC(tid, "manicure-classic"))).toBe(false);
    expect((await api.as(ANNA)("GET", "/api/bookings/my?tab=past")).body.bookings[0].items[0].name.uk).toBeTruthy();
  });

  it("categories: add, rename; only an empty one is deleted", async () => {
    const add = await admin("POST", "/api/admin/categories", { nameUk: "Догляд", icon: "sparkles" });
    expect(add.status).toBe(201);
    const ren = await admin("PATCH", `/api/admin/categories/${add.body.id}`, { nameUk: "Догляд+", nameEn: "Care", icon: "sparkles" });
    expect(ren.body.catalog.categories.at(-1)).toMatchObject({ name: { uk: "Догляд+", en: "Care" } });
    expect((await admin("DELETE", `/api/admin/categories/${enc(ren.body.catalog.categories[0].id)}`)).status).toBe(422);
    expect((await admin("DELETE", `/api/admin/categories/${add.body.id}`)).status).toBe(200);
  });

  it("DM-05: the first edit in a demo salon copies the preset to D1 once and keeps everything else", async () => {
    const demo = createTestApi({ MODE: "demo" });
    const me = demo.as(ANNA);
    const before = (await me("GET", "/api/admin/catalog")).body;
    expect((demo.t.sqlite.prepare("select count(*) n from services").get() as { n: number }).n).toBe(0);
    const r = await me("POST", "/api/admin/services", { ...SERVICE, categoryId: before.categories[0].id });
    expect(r.status).toBe(201);
    expect(r.body.catalog.services.slice(0, -1)).toEqual(before.services);
    expect(r.body.catalog.masters).toEqual(before.masters);
  });
});

describe("AD-15: masters (A-06)", () => {
  it("create, change services, hide: clients no longer see or book the hidden one", async () => {
    const r = await admin("POST", "/api/admin/masters", { name: "Ірина", titleUk: "Майстриня", serviceIds: [SVC(tid, "manicure-classic")], visible: true });
    expect(r.status).toBe(201);
    const mine = r.body.catalog.masters.at(-1);
    expect(mine).toMatchObject({ id: r.body.id, name: "Ірина", title: { uk: "Майстриня", en: "Майстриня" }, photo: null, serviceIds: [SVC(tid, "manicure-classic")] });
    const upd = await admin("PATCH", `/api/admin/masters/${r.body.id}`, { name: "Ірина", titleUk: "", titleEn: "", serviceIds: [SVC(tid, "manicure-gel")], visible: false });
    expect(upd.body.catalog.masters.at(-1)).toMatchObject({ serviceIds: [SVC(tid, "manicure-gel")], visible: false });
    const salon = (await api.as(ANNA)("GET", "/api/salon")).body.salon;
    expect(salon.masters.some((m: { id: string }) => m.id === r.body.id)).toBe(false);
    expect((await admin("POST", "/api/admin/masters", { name: "X", serviceIds: ["nope"], visible: true })).status).toBe(422);
  });

  it("deleting: blocked by future bookings; afterwards old bookings keep the name and the access is gone", async () => {
    await book(kyiv(TUE, "11:00"));
    const id = enc(OKSANA(tid));
    expect((await admin("DELETE", `/api/admin/masters/${id}`)).body.error).toEqual({ code: "HAS_BOOKINGS", details: { n: 1 } });
    clock.now = () => NOW + 3 * 24 * H;
    expect((await admin("DELETE", `/api/admin/masters/${id}`)).status).toBe(200);
    const past = (await api.as(ANNA)("GET", "/api/bookings/my?tab=past")).body.bookings[0];
    expect(past.masterName).toMatch(/^Оксана/);
    expect((await api.as(OKSANA_TG)("GET", "/api/me")).body.me.roles.masterId).toBe(null);
  });
});

describe("AD-16: weekly hours (A-07, E20)", () => {
  const week = (startMin: number, endMin: number, breaks: { weekday: number; startMin: number; endMin: number }[] = []) => ({
    hours: [0, 1, 2, 3, 4].map((weekday) => ({ weekday, startMin, endMin })),
    breaks,
  });

  it("the new week replaces the old one and clients see other slots", async () => {
    const url = `/api/admin/masters/${enc(OKSANA(tid))}/hours`;
    const r = await admin("PUT", url, week(12 * 60, 15 * 60, [{ weekday: 1, startMin: 13 * 60, endMin: 14 * 60 }]));
    expect(r.status).toBe(200);
    expect(r.body.hours).toHaveLength(5);
    expect((await admin("GET", url)).body).toEqual(r.body);
    const slots = await api.as(ANNA)("GET", `/api/slots?services=${enc(SVC(tid, "manicure-classic"))}&master=${enc(OKSANA(tid))}&date=${TUE}`);
    const times: number[] = JSON.stringify(slots.body).match(/"startAt":\d+/g)!.map((x) => Number(x.slice(10)));
    expect(Math.min(...times)).toBe(kyiv(TUE, "12:00"));
    expect(times.some((t) => t >= kyiv(TUE, "13:00") && t < kyiv(TUE, "14:00"))).toBe(false);
  });

  it("E20: a change that leaves a booking outside is refused with the count, nothing is written", async () => {
    await book(kyiv(TUE, "17:00"));
    const url = `/api/admin/masters/${enc(OKSANA(tid))}/hours`;
    const before = (await admin("GET", url)).body;
    const r = await admin("PUT", url, week(10 * 60, 16 * 60));
    expect(r.status).toBe(409);
    expect(r.body.error).toEqual({ code: "HAS_BOOKINGS", details: { n: 1 } });
    expect((await admin("GET", url)).body).toEqual(before);
    expect((await admin("PUT", url, week(10 * 60, 19 * 60))).status).toBe(200);
  });

  it("invalid weeks → 422", async () => {
    const url = `/api/admin/masters/${enc(OKSANA(tid))}/hours`;
    expect((await admin("PUT", url, week(15 * 60, 12 * 60))).status).toBe(422);
    expect((await admin("PUT", url, week(10 * 60, 15 * 60, [{ weekday: 0, startMin: 14 * 60, endMin: 16 * 60 }]))).status).toBe(422);
    expect((await admin("PUT", url, week(10 * 60, 15 * 60, [{ weekday: 6, startMin: 11 * 60, endMin: 12 * 60 }]))).status).toBe(422);
  });

  it("pure rules: overlaps, and a booking already outside the old week does not block", () => {
    const r = (weekday: number, startMin: number, endMin: number) => ({ weekday, startMin, endMin });
    expect(weekIssue({ hours: [r(0, 600, 900), r(0, 840, 1000)], breaks: [] })).toBe("hours");
    expect(weekIssue({ hours: [r(0, 600, 900)], breaks: [r(0, 700, 720), r(0, 710, 730)] })).toBe("breaks");
    const late = { startAt: kyiv("2026-12-14", "20:00"), endAt: kyiv("2026-12-14", "21:00") };
    const before = { hours: [r(0, 600, 1140)], breaks: [] };
    const after = { hours: [r(0, 600, 900)], breaks: [] };
    expect(outsideNewWeek([late], before, after, "Europe/Kyiv")).toEqual([]);
    expect(outsideNewWeek([{ startAt: kyiv("2026-12-14", "16:00"), endAt: kyiv("2026-12-14", "17:00") }], before, after, "Europe/Kyiv")).toHaveLength(1);
  });
});

describe("AD-17: «Майстер не може працювати» (E2, F-A8)", () => {
  const url = (what: string) => `/api/admin/masters/${enc(OKSANA(tid))}/unavailable/${what}`;
  const preview = async (from = TUE, to = TUE) => (await admin("POST", url("preview"), { from, to })).body.bookings;

  it("preview: bookings of the period with masters who are free and can do the services", async () => {
    const free = await book(kyiv(TUE, "11:00"));
    const taken = await book(kyiv(TUE, "15:00"));
    await book(kyiv(WED, "11:00"));
    await book(kyiv(TUE, "15:00"), BEN, { master: MARYNA(tid) });
    const list = await preview();
    expect(list.map((x: { booking: { id: string } }) => x.booking.id)).toEqual([free.id, taken.id]);
    expect(list[0].masters).toContain(MARYNA(tid));
    expect(list[0].masters).not.toContain(OKSANA(tid));
    expect(list[1].masters).not.toContain(MARYNA(tid));
    expect(list[0].notified).toBe(true);
    expect((await admin("POST", url("preview"), { from: WED, to: TUE })).status).toBe(422);
    expect((await admin("POST", url("preview"), { from: "2026-12-01", to: "2026-12-02" })).status).toBe(422);
  });

  it("apply: transfer and cancel with messages; the period becomes time off; repeating it changes nothing", async () => {
    const a = await book(kyiv(TUE, "11:00"));
    const b = await book(kyiv(TUE, "15:00"), BEN);
    defaultTelegram().calls.length = 0;
    const body = {
      from: TUE,
      to: TUE,
      reason: "personal",
      decisions: [
        { bookingId: a.id, version: 1, action: "transfer", toMaster: MARYNA(tid) },
        { bookingId: b.id, version: 1, action: "cancel" },
      ],
    };
    const r = await admin("POST", url("apply"), body);
    expect(r.status).toBe(200);
    expect(r.body.results).toEqual([
      { bookingId: a.id, ok: true },
      { bookingId: b.id, ok: true },
    ]);
    expect(one("select master_id, start_at, status from bookings where id = ?", a.id)).toEqual({ master_id: MARYNA(tid), start_at: a.startAt, status: "confirmed" });
    expect(one("select status from bookings where id = ?", b.id)).toEqual({ status: "cancelled_salon" });

    const [changed] = sent(ANNA.id);
    expect(changed?.text).toMatch(/^Невелика зміна: вас прийме Марина.*\nвт, 15 грудня, 11:00–.+\n[^]+\nОксана.* не зможе прийняти вас\. Усе інше без змін\.$/);
    expect(changed?.buttons.map((x) => x.text)).toEqual(["Підходить", "Обрати інший час", "Скасувати"]);
    const [away] = sent(BEN.id);
    expect(away?.text).toMatch(/^Unfortunately, .+ can't see you\nTue, December 15, 3:00–.+\n.+\nChoose another time or pro:$/);
    expect(away?.buttons[0]?.web_app?.url).toContain(`rebook_${b.id}`);
    expect(sent(MARYNA_TG.id).map((m) => m.text.slice(0, 2))).toEqual(["🆕"]);
    expect(sent(OKSANA_TG.id)).toHaveLength(2);
    expect(sent(ADMIN.id)).toEqual([]);

    const off = one<{ n: number; kind: string }>("select count(*) n, max(kind) kind from time_off where master_id = ?", OKSANA(tid));
    expect(off).toEqual({ n: 1, kind: "dayoff" });
    const again = await admin("POST", url("apply"), body);
    expect(again.body.results.map((x: { ok: boolean }) => x.ok)).toEqual([false, false]);
    expect(one<{ n: number }>("select count(*) n from time_off where master_id = ?", OKSANA(tid)).n).toBe(1);
    expect(await preview()).toEqual([]);
  });

  it("one conflict does not stop the rest; a stale version is reported (E21)", async () => {
    const a = await book(kyiv(TUE, "11:00"));
    const b = await book(kyiv(TUE, "15:00"));
    await book(kyiv(TUE, "11:00"), BEN, { master: MARYNA(tid) });
    const r = await admin("POST", url("apply"), {
      from: TUE,
      to: TUE,
      reason: "sick",
      decisions: [
        { bookingId: a.id, version: 1, action: "transfer", toMaster: MARYNA(tid) },
        { bookingId: b.id, version: 1, action: "cancel" },
      ],
    });
    expect(r.body.results).toEqual([
      { bookingId: a.id, ok: false, code: "OVERLAP" },
      { bookingId: b.id, ok: true },
    ]);
    expect((await preview()).map((x: { booking: { id: string } }) => x.booking.id)).toEqual([a.id]);
    const stale = await admin("POST", url("apply"), { from: TUE, to: TUE, reason: "sick", decisions: [{ bookingId: a.id, version: 9, action: "cancel" }] });
    expect(stale.body.results[0].code).toBe("VERSION_CONFLICT");
  });

  it("after a transfer the client cancels from the message without it counting as late, even past the deadline", async () => {
    const a = await book(kyiv(TUE, "11:00"));
    await admin("POST", url("apply"), { from: TUE, to: TUE, reason: "sick", decisions: [{ bookingId: a.id, version: 1, action: "transfer", toMaster: MARYNA(tid) }] });
    clock.now = () => a.startAt - 30 * MIN;
    let n = 0;
    const press = (who: typeof ANNA, data: string) =>
      call(
        api.env,
        "POST",
        "/bot/webhook",
        { update_id: 9000 + ++n, callback_query: { id: `c${n}`, from: { is_bot: false, ...who }, chat_instance: "x", data, message: { message_id: 7, date: 0, chat: { id: who.id, type: "private" }, text: "…" } } },
        { "X-Telegram-Bot-Api-Secret-Token": "s3cret" },
      );
    const status = () => one<{ status: string }>("select status from bookings where id = ?", a.id).status;
    await press(BEN, `mc:cancel:${a.id}`); // someone else's booking
    await press(ANNA, `mc:ok:${a.id}`);
    expect(String(defaultTelegram().calls.at(-1)!.body.text)).toMatch(/\n\n✅ Дякуємо, чекаємо!$/);
    await press(ANNA, `mc:ask:${a.id}`);
    expect(status()).toBe("confirmed");
    expect(defaultTelegram().calls.some((c) => c.method === "editMessageText" && c.body.text === "Скасувати запис на вт, 15 груд о 11:00?")).toBe(true);
    await press(ANNA, `mc:cancel:${a.id}`);
    expect(status()).toBe("cancelled_client");
    expect(one("select late_cancel from bookings where id = ?", a.id)).toEqual({ late_cancel: 0 });
    expect(one("select late_cancel_count n from clients where tg_id = ?", ANNA.id)).toEqual({ n: 0 });
  });
});

describe("AD-18: client card (A-12)", () => {
  it("bookings, spent sum, counters; block, unblock, reset", async () => {
    const a = await book(kyiv(TUE, "11:00"));
    const clientId = one<{ id: string }>("select id from clients where tg_id = ?", ANNA.id).id;
    clock.now = () => a.startAt + 5 * MIN;
    await admin("POST", `/api/admin/bookings/${a.id}/arrived`, { version: 1 });
    const card = (await admin("GET", `/api/admin/clients/${clientId}`)).body;
    expect(card.client).toMatchObject({ id: clientId, visits: 1, blocked: false, botBlocked: false, hasTelegram: true });
    expect(card.spentMinor).toBe(one<{ total_minor: number }>("select total_minor from bookings where id = ?", a.id).total_minor);
    expect(card.bookings).toHaveLength(1);
    expect(card.bookings[0].masterName).toMatch(/^Оксана/);

    // E11: the client blocked the bot — the salon sees that messages do not reach them.
    api.t.sqlite.prepare("update users set bot_blocked = 1 where tg_id = ?").run(ANNA.id);
    expect((await admin("GET", `/api/admin/clients/${clientId}`)).body.client.botBlocked).toBe(true);

    expect((await admin("POST", `/api/admin/clients/${clientId}/block`)).body.client.blocked).toBe(true);
    const no = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "11:00"), { idempotencyKey: idemKey() }));
    expect(no.body.error.code).toBe("CLIENT_BLOCKED");
    expect((await admin("POST", `/api/admin/clients/${clientId}/unblock`)).body.client.blocked).toBe(false);
    api.t.sqlite.prepare("update clients set no_show_count = 2, late_cancel_count = 1 where id = ?").run(clientId);
    expect((await admin("POST", `/api/admin/clients/${clientId}/reset-counters`)).body.client).toMatchObject({ noShows: 0, lateCancels: 0 });
    expect((await admin("GET", "/api/admin/clients/nope")).status).toBe(404);
  });

  it("AC-03: only an admin reaches the new routes", async () => {
    for (const path of ["/api/admin/catalog", "/api/admin/clients/x", `/api/admin/masters/${enc(OKSANA(tid))}/hours`]) {
      expect((await api.as(ANNA)("GET", path)).status).toBe(403);
      expect((await api.as(OKSANA_TG)("GET", path)).status).toBe(403);
    }
  });
});

describe("AD-19: English address (decision 56)", () => {
  it("clients get both; without an English one the Ukrainian is repeated", async () => {
    const address = async () => (await api.as(BEN)("GET", "/api/salon")).body.salon.address;
    expect(await address()).toEqual({ uk: "вул. Саксаганського, 41, Київ", en: "41 Saksahanskoho St, Kyiv" });
    await book(kyiv(TUE, "11:00"), BEN);
    expect(sent(BEN.id)[0]?.text).toContain("\n41 Saksahanskoho St, Kyiv");
    api.t.sqlite.prepare("update tenants set address_en = null").run();
    expect((await address()).en).toBe("вул. Саксаганського, 41, Київ");
  });
});
