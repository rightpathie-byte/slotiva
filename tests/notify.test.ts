// Notifications right after booking events (04-flows F-C2, F-C5, F-A9, §4; 08-quality NT-*).
import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateTenantSettings } from "../src/db/repos/tenants";
import { DEFAULT_SETTINGS } from "../shared/types";
import { bookingBody, createTestApi, kyiv, makeMember, MARYNA, OKSANA, productionSalon, type TestApi } from "./helpers/api";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

const TUE = "2026-12-15";
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const OKSANA_TG = { id: 302, first_name: "Оксана", language_code: "uk" };
const MARYNA_TG = { id: 303, first_name: "Marina", language_code: "en" };

interface Sent {
  chatId: number;
  text: string;
  html: string;
  photo?: string;
  buttons: { text: string; url?: string; web_app?: { url: string }; callback_data?: string }[];
}

function sent(): Sent[] {
  return defaultTelegram()
    .calls.filter(isMessage)
    .map((c) => {
      const markup = c.body.reply_markup as { inline_keyboard?: Sent["buttons"][] } | undefined;
      return { chatId: Number(c.body.chat_id), text: shown(c), html: String(c.body.text ?? c.body.caption), photo: c.body.photo as string | undefined, buttons: (markup?.inline_keyboard ?? []).flat() };
    });
}
const to = (id: number) => sent().filter((m) => m.chatId === id);

let api: TestApi;
let tenantId: string;

beforeEach(async () => {
  api = createTestApi({ MODE: "production" });
  tenantId = (await productionSalon(api)).id;
  await makeMember(api, tenantId, ADMIN, "admin");
  await makeMember(api, tenantId, OKSANA_TG, "master", OKSANA(tenantId));
  await makeMember(api, tenantId, MARYNA_TG, "master", MARYNA(tenantId));
  defaultTelegram().calls.length = 0;
});

async function book(startAt = kyiv(TUE, "11:00")) {
  const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, startAt));
  expect(r.status).toBe(201);
  return r.body.booking as { id: string; version: number };
}

describe("NT-01: new booking → client, admins and the booking's master", () => {
  it("MSG-BOOKED, MSG-ADM-NEW, MSG-M-NEW; the other master gets nothing", async () => {
    const b = await book();
    const [client] = to(ANNA.id);
    expect(client?.text).toMatch(/^✅ Ви записані в Lumi Beauty Studio\nвт, 15 грудня, 11:00–12:00\n.+\nМайстер: Оксана Коваль\nвул\. .+\nНа місці \d+ грн$/);
    expect(client?.html).toMatch(/^<b>✅ .+<\/b>\n<blockquote><b>вт, 15 грудня, 11:00–12:00<\/b>\n[^]+<\/blockquote>\nНа місці <b>/);
    expect(client?.photo).toMatch(/^https?:\/\/.+\/media\/salon\/cover\.jpg$/);
    expect(client?.buttons.map((x) => x.text)).toContain("Мої записи");
    expect(client?.buttons.find((x) => x.text.includes("календар"))?.url).toContain(`/ics/${b.id}?t=`);

    const [adm] = to(ADMIN.id);
    expect(adm?.text).toMatch(/^🆕 Новий запис: Олена\nвт, 15 грудня, 11:00–12:00\n/);
    expect(adm?.photo).toBeUndefined();
    expect(adm?.text).not.toContain("Демо");
    expect(adm?.buttons[0]?.web_app?.url).toContain(`#/admin/booking/${b.id}`);

    expect(to(OKSANA_TG.id)[0]?.text).toMatch(/^🆕 До вас записалися: Олена\nвт, 15 грудня, 11:00–12:00\n/);
    expect(to(MARYNA_TG.id)).toHaveLength(0);
  });

  it("manual approval: only admins, with Approve / Decline buttons", async () => {
    await updateTenantSettings(api.t.db, tenantId, { ...DEFAULT_SETTINGS, manualApproval: true });
    const b = await book();
    expect(to(ANNA.id)).toHaveLength(0);
    expect(to(OKSANA_TG.id)).toHaveLength(0);
    const [adm] = to(ADMIN.id);
    expect(adm?.text.startsWith("🕓 Запис чекає підтвердження")).toBe(true);
    expect(adm?.buttons.map((x) => x.callback_data).filter(Boolean)).toEqual([`adm:approve:${b.id}`, `adm:decline:${b.id}`]);
  });
});

describe("NT-02: client reschedules and cancels", () => {
  it("reschedule → MSG-RESCHEDULED, MSG-ADM-RESCH, MSG-M-RESCH", async () => {
    const b = await book();
    defaultTelegram().calls.length = 0;
    const r = await api.as(ANNA)("POST", `/api/bookings/${b.id}/reschedule`, { startAt: kyiv(TUE, "13:00") });
    expect(r.status).toBe(200);
    expect(to(ANNA.id)[0]?.text).toMatch(/^🔄 Перенесли ваш запис\nвт, 15 грудня, 13:00–14:00\n.+\nМайстер: Оксана Коваль\nвул\. /);
    expect(to(ADMIN.id)[0]?.text).toMatch(/^🔄 Перенесення: Олена\nБуло: вт, 15 грудня, 11:00–12:00\nвт, 15 грудня, 13:00–14:00\n.+\nМайстер: Оксана Коваль$/);
    expect(to(OKSANA_TG.id)[0]?.text).toMatch(/^🔄 Перенесено: Олена\nБуло: вт, 15 грудня, 11:00–12:00\nвт, 15 грудня, 13:00–14:00\n.+$/);
  });

  it("cancel → MSG-CANCELLED with «Записатися знову», admins and master; a repeated cancel sends nothing", async () => {
    const b = await book();
    defaultTelegram().calls.length = 0;
    expect((await api.as(ANNA)("POST", `/api/bookings/${b.id}/cancel`)).status).toBe(200);
    const [client] = to(ANNA.id);
    expect(client?.text).toMatch(/^Скасували запис\nвт, 15 грудня, 11:00–12:00\n[^]+\nБудемо раді бачити вас іншим разом\.$/);
    expect(client?.buttons[0]?.web_app?.url).toContain(`#/go/rebook_${b.id}`);
    expect(to(ADMIN.id)[0]?.text).toMatch(/^❌ Скасування: Олена\nвт, 15 грудня, 11:00–12:00\n.+\nМайстер: Оксана Коваль$/);
    expect(to(OKSANA_TG.id)[0]?.text).toMatch(/^❌ Скасовано: Олена\nвт, 15 грудня, 11:00–12:00\n.+$/);

    defaultTelegram().calls.length = 0;
    expect((await api.as(ANNA)("POST", `/api/bookings/${b.id}/cancel`)).status).toBe(200);
    expect(sent()).toHaveLength(0);
  });
});

describe("NT-03: English recipients get English texts", () => {
  it("the other master in English", async () => {
    const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "11:00"), { master: MARYNA(tenantId) }));
    expect(r.status).toBe(201);
    expect(to(MARYNA_TG.id)[0]?.text).toMatch(/^🆕 New booking: Олена\nTue, December 15, 11:00 AM–12:/);
  });
});

describe("NT-04: demo — the visitor gets the admin and master messages with a marker", () => {
  it("one booking → 3 messages to the same person, the admin and master ones marked", async () => {
    const demo = createTestApi();
    const VISITOR = { id: 401, first_name: "Віка", language_code: "uk" };
    const me = await demo.as(VISITOR)("GET", "/api/me");
    expect(me.status).toBe(200);
    const tenant = (demo.t.sqlite.prepare("select id from tenants").get() as { id: string }).id;
    const q = `date=${TUE}&services=${encodeURIComponent(bookingBody(tenant, 0).services[0] as string)}&master=${encodeURIComponent(OKSANA(tenant))}`;
    const slots = await demo.as(VISITOR)("GET", `/api/slots?${q}`);
    const first = [...slots.body.morning, ...slots.body.afternoon, ...slots.body.evening][0] as { startAt: number };
    defaultTelegram().calls.length = 0;
    const r = await demo.as(VISITOR)("POST", "/api/bookings", bookingBody(tenant, first.startAt));
    expect(r.status).toBe(201);
    const texts = to(VISITOR.id).map((m) => m.text);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain("✅ Ви записані в ");
    expect(texts[1]).toMatch(/^🆕 Новий запис: [^]+\n\nДемо: так отримає адміністратор\.$/);
    expect(texts[2]).toMatch(/^🆕 До вас записалися: [^]+\n\nДемо: так отримає майстер Оксана Коваль\.$/);
  });
});

describe("NT-07: demo — a visit to several masters", () => {
  it("the visitor sees what each of the three masters gets, only their own part; no wrong «Мій день» button", async () => {
    const demo = createTestApi();
    const VISITOR = { id: 402, first_name: "Віка", language_code: "uk" };
    const me = demo.as(VISITOR);
    expect((await me("GET", "/api/me")).status).toBe(200);
    const body = (await me("GET", "/api/salon")).body;
    const salon = body.salon ?? body;
    const id = (uk: string) => salon.services.find((s: { name: { uk: string } }) => s.name.uk.startsWith(uk)).id as string;
    const plans = await me("GET", `/api/plans?services=${["Манікюр класичний", "Корекція", "Жіноча"].map((x) => encodeURIComponent(id(x))).join(",")}`);
    const parts = plans.body.plans[0].parts as { services: string[]; masterId: string; startAt: number }[];
    defaultTelegram().calls.length = 0;
    const r = await me("POST", "/api/visits", { parts: parts.map((p) => ({ services: p.services, master: p.masterId, startAt: p.startAt })), name: "Віка", payOnSite: true, idempotencyKey: "nt-07-key" });
    expect(r.status).toBe(201);
    const nameOf = (mid: string) => salon.masters.find((m: { id: string }) => m.id === mid).name as string;
    const own = parts.filter((p) => p.masterId.endsWith(":oksana")).length;
    const masters = to(VISITOR.id).filter((m) => m.text.startsWith("🆕 До вас"));
    expect(masters.map((m) => /майстер (.+)\.$/.exec(m.text)?.[1]).sort()).toEqual(parts.map((p) => nameOf(p.masterId)).sort());
    expect(defaultTelegram().calls.filter((c) => JSON.stringify(c).includes("До вас") && JSON.stringify(c).includes("inline_keyboard"))).toHaveLength(own);
  });
});

describe("NT-05: a low review reaches the admins", () => {
  it("rating 2 with a comment → MSG-ADM-REVIEW-LOW; rating 5 → nothing", async () => {
    const b = await book();
    api.t.sqlite.prepare("update bookings set status = 'completed' where id = ?").run(b.id);
    defaultTelegram().calls.length = 0;
    expect((await api.as(ANNA)("POST", `/api/bookings/${b.id}/review`, { rating: 2, comment: "Довго чекала" })).status).toBe(201);
    expect(to(ADMIN.id)[0]?.text).toBe("⚠️ Відгук 2★: Олена\nМайстер: Оксана Коваль\n«Довго чекала»");

    const b2 = await book(kyiv(TUE, "15:00"));
    api.t.sqlite.prepare("update bookings set status = 'completed' where id = ?").run(b2.id);
    defaultTelegram().calls.length = 0;
    expect((await api.as(ANNA)("POST", `/api/bookings/${b2.id}/review`, { rating: 5 })).status).toBe(201);
    expect(sent()).toHaveLength(0);
  });

  it("a blocked bot is skipped without failing the request", async () => {
    defaultTelegram().fail = { code: 403, description: "Forbidden: bot was blocked by the user" };
    const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "11:00")));
    defaultTelegram().fail = null;
    expect(r.status).toBe(201);
  });
});

describe("NT-06: the salon's photo never costs the client the confirmation", () => {
  it("Telegram could not load the photo → the same message without it", async () => {
    defaultTelegram().fail = { code: 400, description: "Bad Request: failed to get HTTP URL content", times: 1 };
    await book();
    const got = to(ANNA.id);
    expect(got.map((m) => m.photo !== undefined)).toEqual([true, false]);
    expect(got[1]?.html).toBe(got[0]?.html);
    expect(got[1]?.buttons).toEqual(got[0]?.buttons);
  });

  it("the cover of every niche exists as JPEG", () => {
    for (const p of ["salon", "barbershop", "clinic", "sto"]) expect(existsSync(`webapp/public/media/${p}/cover.jpg`), p).toBe(true);
  });
});
