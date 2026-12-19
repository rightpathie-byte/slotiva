// F-D7: the developer hears about every new person in the demo, and nothing about who they are.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { MAX_VISITOR_MESSAGES, sourceOf } from "../src/bot/visitor";
import type { Env } from "../src/env";
import { call, createTestApi, NOW, productionSalon, type TestApi } from "./helpers/api";
import { startFakeTelegram, type FakeTelegram } from "./helpers/fakeTelegram";

const DEV = 900_900;
const GUEST = { id: 77_123_456, first_name: "Марічка", last_name: "Таємна", username: "secret_guest", language_code: "uk" };

let tg: FakeTelegram;
beforeAll(async () => void (tg = await startFakeTelegram()));
afterAll(() => tg.close());
beforeEach(() => {
  tg.calls.length = 0;
  tg.fail = null;
});

const demo = (over: Partial<Env> = {}) => createTestApi({ TELEGRAM_API_ROOT: tg.apiRoot, DEV_TELEGRAM_ID: String(DEV), ...over } as Partial<Env>);
const to = (id: number) => tg.calls.filter((c) => c.method === "sendMessage" && Number(c.body.chat_id) === id).map((c) => String(c.body.text));
let updateId = 0;
async function start(api: TestApi, from: { id: number; first_name: string }, payload = "") {
  const update = {
    update_id: ++updateId,
    message: {
      message_id: updateId, date: 0, chat: { id: from.id, type: "private" }, from: { is_bot: false, ...from },
      text: `/start ${payload}`.trim(), entities: [{ type: "bot_command", offset: 0, length: 6 }],
    },
  };
  expect((await call(api.env, "POST", "/bot/webhook", update, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" })).status).toBe(200);
}

it("VN-01: the first /start → one message to the developer, with the link's label and no personal data", async () => {
  const api = demo();
  await start(api, GUEST, "from_freelancehunt");
  await start(api, GUEST, "from_upwork");
  await api.as(GUEST)("GET", "/api/me");
  expect(to(DEV)).toEqual(["👀 Нова людина в демо\nЗвідки: freelancehunt\nМова: українська\nСьогодні: 1, усього: 1"]);
  for (const secret of [GUEST.first_name, GUEST.last_name, GUEST.username, String(GUEST.id)]) expect(JSON.stringify(to(DEV))).not.toContain(secret);
  expect(to(GUEST.id)).toHaveLength(2); // the guest's own answers are as before
  expect(JSON.stringify(to(GUEST.id))).not.toContain("👀");
});

it("VN-02: the app opened first, two requests at once → still one message; no label → said so", async () => {
  const api = demo();
  const guest = { ...GUEST, language_code: "de" };
  await Promise.all([api.as(guest)("GET", "/api/me"), api.as(guest)("GET", "/api/me")]);
  await start(api, guest);
  expect(to(DEV)).toEqual(["👀 Нова людина в демо\nЗвідки: посилання без мітки\nМова: англійська\nСьогодні: 1, усього: 1"]);
  await api.as({ ...GUEST, id: 5 }, { startParam: "from_upwork" })("GET", "/api/me");
  expect(to(DEV)[1]).toContain("Звідки: upwork");
  expect(to(DEV)[1]).toContain("Сьогодні: 2, усього: 2");
});

it("VN-03: nothing in a real salon, without DEV_TELEGRAM_ID, or about the developer", async () => {
  const salon = demo({ MODE: "production" });
  await productionSalon(salon);
  await start(salon, GUEST);
  const off = demo({ DEV_TELEGRAM_ID: "" });
  await start(off, GUEST);
  await start(demo(), { id: DEV, first_name: "Dev" });
  expect(tg.calls.filter((c) => String(c.body.text).includes("👀"))).toEqual([]);
});

it("VN-04: Telegram refuses the message to the developer → the visitor notices nothing", async () => {
  tg.fail = { code: 403, description: "Forbidden: bot was blocked by the user", times: 1 };
  expect((await demo().as(GUEST)("GET", "/api/me")).status).toBe(200);
});

it("VN-05: a crowd: message 50 says it is the last one today, then silence", async () => {
  const api = demo();
  const add = api.t.sqlite.prepare("insert into users (tg_id, first_name, lang, bot_blocked, created_at) values (?, 'x', 'uk', 0, ?)");
  add.run(1, NOW - 48 * 3_600_000); // not today
  for (let i = 2; i <= MAX_VISITOR_MESSAGES; i++) add.run(i, NOW);
  await start(api, { id: 1001, first_name: "A" });
  await start(api, { id: 1002, first_name: "B" });
  expect(to(DEV)).toHaveLength(1);
  expect(to(DEV)[0]).toContain("Сьогодні: 50, усього: 51\nНа сьогодні це останнє сповіщення. Решту порахує ранковий звіт.");
});

it("VN-06: only a simple label is accepted from the link", () => {
  expect(sourceOf("from_Upwork")).toBe("upwork");
  for (const bad of [null, "", "book", "from_", "from_<b>", "from_a b", `from_${"x".repeat(25)}`]) expect(sourceOf(bad)).toBeNull();
});
