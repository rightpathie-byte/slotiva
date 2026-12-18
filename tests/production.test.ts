// A real salon (MODE=production) made by init-tenant shows nothing of the demo (stage 14, AC-06, S-06).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/api/context";
import { createSalon } from "../src/data/newSalon";
import { getDb } from "../src/db/client";
import { runScheduled } from "../src/scheduler";
import { bookingBody, call, createTestApi, H, kyiv, NOW, OKSANA, type Caller, type TestApi } from "./helpers/api";
import { defaultTelegram } from "./helpers/setup";

const OWNER = { id: 701, first_name: "Ірина", language_code: "uk" };
const CLIENT = { id: 702, first_name: "Оля", language_code: "uk" };
const EN = { id: 703, first_name: "Ann", language_code: "en" };
const DEMO = /демо|\bdemo|пісочниц|sandbox|syn_|тестова картка|test card|example_dev/i;

let api: TestApi;
let tid: string;
let owner: Caller;
let client: Caller;
beforeEach(async () => {
  api = createTestApi({ MODE: "production", CONTACT_LINKS: JSON.stringify([{ label: "Telegram", url: "https://t.me/example_dev" }]) });
  ({ id: tid } = (await createSalon(getDb(api.env.DB), { preset: "salon", name: "Студія Вишня", address: "", phone: "", admins: [OWNER.id], lang: "uk", timezone: "Europe/Kyiv" }, NOW)).tenant);
  owner = api.as(OWNER);
  client = api.as(CLIENT);
  defaultTelegram().calls.length = 0;
});
afterEach(() => void (clock.now = () => NOW));

let n = 0;
/** Sends an update to the bot; returns everything the bot sent, as JSON. */
async function bot(from: typeof OWNER, what: { text: string } | { data: string }): Promise<{ method: string; body: Record<string, unknown> }[]> {
  const calls = defaultTelegram().calls;
  const before = calls.length;
  const base = { message_id: ++n, date: 0, chat: { id: from.id, type: "private" }, from: { is_bot: false, ...from } };
  const command = "text" in what && what.text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: what.text.split(" ")[0]!.length }] : undefined;
  const body = "text" in what ? { message: { ...base, text: what.text, entities: command } } : { callback_query: { id: `q${n}`, chat_instance: "x", from: base.from, data: what.data, message: { ...base, text: "…" } } };
  expect((await call(api.env, "POST", "/bot/webhook", { update_id: ++n, ...body }, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" })).status).toBe(200);
  return calls.slice(before);
}
const book = (as: Caller, hhmm: string) => as("POST", "/api/bookings", bookingBody(tid, kyiv("2026-12-15", hhmm), { master: OKSANA(tid) }));

describe("PR-01: a real salon has nothing of the demo", () => {
  it("every screen's data: no made-up visits, clients, income, developer links", async () => {
    expect((await client("GET", "/api/me")).body.me).toMatchObject({ mode: "production", devLinks: [], roles: { admin: false, masterId: null } });
    expect((await client("GET", "/api/bookings/my?tab=past")).body.bookings).toEqual([]);
    expect((await owner("GET", "/api/admin/clients?q=")).body.clients).toEqual([]);
    expect((await book(client, "10:00")).status).toBeLessThan(300);
    const week = "from=2026-12-14&to=2026-12-20";
    for (const path of ["/api/me", "/api/salon", "/api/bookings/my?tab=upcoming", "/api/bookings/my?tab=past"]) {
      const r = await client("GET", path);
      expect(r.status, path).toBe(200);
      expect(JSON.stringify(r.body), path).not.toMatch(/syn_|example_dev|"demo"/);
    }
    for (const path of ["/api/me", `/api/admin/schedule?${week}`, "/api/admin/stats?from=2026-11-15&to=2026-12-14", "/api/admin/clients?q=", "/api/admin/catalog", "/api/admin/settings", "/api/admin/sheets"]) {
      const r = await owner("GET", path);
      expect(r.status, path).toBe(200);
      expect(JSON.stringify(r.body), path).not.toMatch(/syn_|example_dev|"demo"/);
    }
    expect((await owner("GET", `/api/admin/schedule?${week}`)).body.bookings).toHaveLength(1);
    expect((await owner("GET", "/api/admin/clients?q=")).body.clients).toHaveLength(1);
  });

  it("nobody gets a salon of their own or another role", async () => {
    for (const who of [CLIENT, EN]) await api.as(who)("GET", "/api/salon");
    expect(api.t.sqlite.prepare("select mode from tenants").all()).toEqual([{ mode: "production" }]);
    for (const path of ["/api/admin/schedule?from=2026-12-14&to=2026-12-14", "/api/master/schedule?from=2026-12-14&to=2026-12-14"]) expect((await client("GET", path)).status, path).toBe(403);
    for (const path of ["preset", "theme", "reset"]) expect((await owner("POST", `/api/demo/${path}`, {})).status, path).toBe(404);
  });

  it("every command and button of the bot, in both languages", async () => {
    for (const who of [CLIENT, EN, OWNER])
      for (const what of [{ text: "/start" }, { text: "/start" }, { text: "/start admin" }, { text: "/book" }, { text: "/my" }, { text: "/help" }, { text: "/lang" }, { text: "/admin" }, { text: "привіт" }, { data: "about" }, { data: "dev" }])
        for (const c of await bot(who, what)) expect(JSON.stringify(c.body), `${JSON.stringify(what)} → ${c.method}`).not.toMatch(DEMO);
  });

  it("notifications and reminders to the client and the owner", async () => {
    await bot(OWNER, { text: "/start" });
    const { body } = await book(client, "10:00");
    for (let t = NOW; t < NOW + 30 * H; t += H) {
      clock.now = () => t;
      await runScheduled(api.env, t);
    }
    expect((await book(client, "12:00")).status).toBeGreaterThanOrEqual(200);
    const all = defaultTelegram().calls;
    expect(all.some((c) => c.body.chat_id === OWNER.id && JSON.stringify(c.body).includes("Новий запис")), JSON.stringify(body)).toBe(true);
    expect(all.filter((c) => c.body.chat_id === CLIENT.id).length).toBeGreaterThan(1);
    for (const c of all) expect(JSON.stringify(c.body), c.method).not.toMatch(DEMO);
  });
});

it("PR-02: «Про салон» without a description has no empty line", async () => {
  const text = String((await bot(CLIENT, { data: "about" })).find((c) => c.method === "sendMessage")?.body.text);
  expect(text).toContain("<b>Студія Вишня</b>\n🕐");
  expect(text).not.toMatch(/\n\s*\n|\n$/);
});

it("PR-03: «Хочу такого бота» answers only in the demo", async () => {
  expect((await bot(CLIENT, { data: "dev" })).map((c) => c.method)).toEqual(["answerCallbackQuery"]);
});
