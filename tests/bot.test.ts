import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Api } from "grammy";
import { startText } from "../src/bot";
import { sendMessage } from "../src/bot/send";
import { normalizePhone } from "../src/bot/handlers/contact";
import { parseContactLinks } from "../src/bot/keyboards";
import { getUser } from "../src/db/repos/users";
import { findDemoTenantByOwner } from "../src/db/repos/tenants";
import type { Env } from "../src/env";
import { botCommands, langFromTelegram, t } from "../src/texts/i18n";
import { BOT_TOKEN, bookingBody, call, createTestApi, kyiv, type TestApi } from "./helpers/api";
import { startFakeTelegram, type ApiCall, type FakeTelegram } from "./helpers/fakeTelegram";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

let tg: FakeTelegram;
beforeAll(async () => {
  tg = await startFakeTelegram();
});
afterAll(() => tg.close());

let api: TestApi;
beforeEach(() => {
  api = createTestApi({
    TELEGRAM_API_ROOT: tg.apiRoot,
    CONTACT_LINKS: JSON.stringify([
      { label: "Telegram", url: "https://t.me/example_dev" },
      { label: "Freelancehunt", url: "https://freelancehunt.com/example" },
    ]),
  } as Partial<Env>);
  tg.calls.length = 0;
  tg.fail = null;
  tg.failWith = null;
});

const OLYA = { id: 42, first_name: "Оля", language_code: "uk" };
const ANN = { id: 43, first_name: "Ann", language_code: "en" };
type From = { id: number; first_name: string; language_code?: string };

let updateId = 0;
function message(from: From, extra: Record<string, unknown>) {
  return {
    update_id: ++updateId,
    message: { message_id: updateId, date: 0, chat: { id: from.id, type: "private", first_name: from.first_name }, from: { is_bot: false, ...from }, ...extra },
  };
}
function command(from: From, text: string) {
  const length = text.split(" ")[0]?.length ?? 0;
  return message(from, { text, entities: [{ type: "bot_command", offset: 0, length }] });
}
function callback(from: From, data: string) {
  return {
    update_id: ++updateId,
    callback_query: {
      id: `cb${updateId}`,
      from: { is_bot: false, ...from },
      chat_instance: "x",
      data,
      message: { message_id: 7, date: 0, chat: { id: from.id, type: "private" }, text: "…" },
    },
  };
}

async function post(body: unknown, secret: string | null = "s3cret") {
  return call(api.env, "POST", "/bot/webhook", body, secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {});
}

/** Sends an update and returns the Telegram calls it made. */
async function send(body: unknown): Promise<ApiCall[]> {
  const from = tg.calls.length;
  const res = await post(body);
  expect(res.status).toBe(200);
  return tg.calls.slice(from).filter((c) => c.method !== "getMe");
}

const sent = (calls: ApiCall[]) => calls.filter((c) => c.method === "sendMessage");
const lastText = (calls: ApiCall[]) => String(sent(calls).at(-1)?.body.text ?? "");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const buttons = (c: ApiCall | undefined): any[] => ((c?.body.reply_markup as { inline_keyboard?: unknown[][] })?.inline_keyboard ?? []).flat();
const URL = "https://slotiva.example.workers.dev";

describe("pure helpers", () => {
  it("language: uk → Ukrainian, anything else → English", () => {
    expect(langFromTelegram("uk")).toBe("uk");
    expect(langFromTelegram("uk-UA")).toBe("uk");
    expect(langFromTelegram("en")).toBe("en");
    expect(langFromTelegram("pl")).toBe("en");
    expect(langFromTelegram(undefined)).toBe("en");
  });

  it("MSG-START: name escaped, demo line only in demo", () => {
    const demo = startText("uk", "<b>x</b>", "Lumi", "demo");
    expect(demo).toContain("Привіт, &lt;b&gt;x&lt;/b&gt;! Я бот запису <b>Lumi</b>.");
    expect(demo).toContain("<i>Це демо Slotiva");
    expect(startText("en", "Ann", "Lumi", "production")).toBe(t("en", "msg.start.text", { first_name: "Ann", salon_name: "Lumi" }));
  });

  it("commands: /admin only in demo, uk and en descriptions", () => {
    expect(botCommands("uk", "demo").map((c) => c.command)).toEqual(["start", "book", "my", "lang", "help", "admin"]);
    expect(botCommands("en", "production").map((c) => c.command)).not.toContain("admin");
    expect(botCommands("uk", "demo")[1]?.description).toBe("Записатися");
    expect(botCommands("en", "demo")[1]?.description).toBe("Book now");
  });

  it("phone normalization and CONTACT_LINKS parsing", () => {
    expect(normalizePhone("380501234567")).toBe("+380501234567");
    expect(normalizePhone("+38 (050) 123-45-67")).toBe("+380501234567");
    expect(normalizePhone("call me")).toBeNull();
    expect(parseContactLinks("not json")).toEqual([]);
    expect(parseContactLinks('[{"label":"x","url":"javascript:alert(1)"},{"label":"T","url":"https://t.me/a"}]')).toEqual([{ label: "T", url: "https://t.me/a" }]);
  });
});

describe("POST /bot/webhook", () => {
  it("rejects a request without the secret", async () => {
    expect((await post(command(OLYA, "/start"), null)).status).toBe(401);
    expect((await post(command(OLYA, "/start"), "wrong")).status).toBe(401);
  });

  it("/start (new, uk, demo): MSG-START with demo line, all buttons, sandbox created", async () => {
    const calls = await send(command(OLYA, "/start"));
    const msg = sent(calls)[0];
    expect(msg?.body.parse_mode).toBe("HTML");
    expect(String(msg?.body.text)).toBe(startText("uk", "Оля", "Lumi Beauty Studio", "demo"));
    expect(buttons(msg).map((b) => b.text)).toEqual(["📅 Записатися", "Мої записи", "ℹ️ Про салон", "⚙️ Увійти як адмін (демо)", "💬 Хочу такого бота"]);
    expect(buttons(msg)[0].web_app.url).toBe(`${URL}/`);
    expect(buttons(msg)[1].web_app.url).toBe(`${URL}/#/my`);
    expect(buttons(msg)[3].web_app.url).toBe(`${URL}/#/admin`);
    expect(await findDemoTenantByOwner(api.t.db, OLYA.id)).not.toBeNull();
  });

  it("/start (en, production): English, no demo line or demo buttons", async () => {
    api.env.MODE = "production";
    const { productionSalon } = await import("./helpers/api");
    await productionSalon(api);
    const calls = await send(command(ANN, "/start"));
    expect(lastText(calls)).toBe("Hi, Ann! I'm the booking bot for <b>Lumi Beauty Studio</b>. Pick a service and a free time — it takes half a minute.");
    expect(buttons(sent(calls)[0]).map((b) => b.text)).toEqual(["📅 Book now", "My bookings", "ℹ️ About"]);
  });

  it("/start again → MSG-START-BACK with the nearest booking", async () => {
    await send(command(OLYA, "/start"));
    expect(lastText(await send(command(OLYA, "/start")))).toBe("З поверненням, Оля!");

    const tenant = await findDemoTenantByOwner(api.t.db, OLYA.id);
    await api.t.d1.prepare("update users set phone = '+380501234567' where tg_id = ?").bind(OLYA.id).run();
    const res = await api.as(OLYA)("POST", "/api/bookings", bookingBody(tenant!.id, kyiv("2026-12-15", "10:00"), { payOnSite: true }));
    expect(res.status).toBe(201);
    expect(lastText(await send(command(OLYA, "/start")))).toBe("З поверненням, Оля!\nВаш найближчий запис: вт, 15 груд о 10:00, Манікюр класичний.");
  });

  it("deep links: book, my, admin, rebook_/resch_/bk_", async () => {
    let calls = await send(command(OLYA, "/start book"));
    expect(lastText(calls)).toBe(t("uk", "msg.book.text"));
    // Every «Записатися» opens the home screen (decision #51).
    expect(buttons(sent(calls)[0])[0].web_app.url).toBe(`${URL}/`);

    calls = await send(command(OLYA, "/start my"));
    expect(buttons(sent(calls)[0])[0].web_app.url).toBe(`${URL}/#/my`);

    calls = await send(command(OLYA, "/start admin"));
    expect(lastText(calls)).toBe(t("uk", "msg.admin.text"));

    calls = await send(command(OLYA, "/start rebook_abc-123"));
    expect(buttons(sent(calls)[0])[0].web_app.url).toBe(`${URL}/#/go/rebook_abc-123`);
    calls = await send(command(OLYA, "/start bk_abc-123"));
    expect(buttons(sent(calls)[0])[0]).toMatchObject({ text: "Мої записи", web_app: { url: `${URL}/#/go/bk_abc-123` } });

    calls = await send(command(OLYA, "/start rebook_<script>"));
    expect(buttons(sent(calls)[0]).length).toBeGreaterThan(3); // unknown payload → main menu
  });

  it("/book, /my, /help, /admin", async () => {
    expect(lastText(await send(command(ANN, "/book")))).toBe("Pick a service and a free time — it takes half a minute.");
    expect(lastText(await send(command(ANN, "/my")))).toBe("Your bookings are in the app. Reschedule or cancel in one tap.");
    const help = await send(command(OLYA, "/help"));
    expect(lastText(help)).toContain("Я записую до <b>Lumi Beauty Studio</b>.\n/book — записатися");
    expect(buttons(sent(help)[0]).map((b) => b.text)).toEqual(["📅 Записатися", "ℹ️ Про салон"]);
    expect(lastText(await send(command(OLYA, "/admin")))).toBe(t("uk", "msg.admin.text"));
  });

  it("/admin in production → E19", async () => {
    api.env.MODE = "production";
    const { productionSalon } = await import("./helpers/api");
    await productionSalon(api);
    expect(lastText(await send(command(OLYA, "/admin")))).toBe(t("uk", "msg.e19.text"));
  });

  it("/lang: picker, choice saved and used in the next replies", async () => {
    const calls = await send(command(OLYA, "/lang"));
    expect(lastText(calls)).toBe("Оберіть мову / Choose language");
    expect(buttons(sent(calls)[0]).map((b) => b.callback_data)).toEqual(["lang:uk", "lang:en"]);

    const pick = await send(callback(OLYA, "lang:en"));
    expect(pick.find((c) => c.method === "editMessageText")?.body.text).toBe("Done, switched to English.");
    expect(pick.some((c) => c.method === "answerCallbackQuery")).toBe(true);
    expect((await getUser(api.t.db, OLYA.id))?.lang).toBe("en");
    // Telegram is still Ukrainian, but the user's choice wins.
    expect(lastText(await send(command(OLYA, "/book")))).toBe("Pick a service and a free time — it takes half a minute.");
  });

  it("contact: own → phone saved; someone else's → not saved, E19", async () => {
    const foreign = await send(message(OLYA, { contact: { phone_number: "380991112233", first_name: "Ira", user_id: 777 } }));
    expect(lastText(foreign)).toBe(t("uk", "msg.e19.text"));
    expect((await getUser(api.t.db, OLYA.id))?.phone).toBeNull();

    const noId = await send(message(OLYA, { contact: { phone_number: "380991112233", first_name: "Ira" } }));
    expect(lastText(noId)).toBe(t("uk", "msg.e19.text"));

    const own = await send(message(OLYA, { contact: { phone_number: "380501234567", first_name: "Оля", user_id: OLYA.id } }));
    expect(lastText(own)).toBe("Дякуємо, телефон збережено.");
    expect((await getUser(api.t.db, OLYA.id))?.phone).toBe("+380501234567");
  });

  it("E19: any other text, sticker or unknown command", async () => {
    const calls = await send(message(ANN, { text: "hello?" }));
    expect(lastText(calls)).toBe("I can only handle bookings for now 🙂 Tap the button below or message the salon.");
    expect(buttons(sent(calls)[0])[0]).toMatchObject({ text: "📅 Book now", web_app: { url: `${URL}/` } });
    expect(lastText(await send(command(ANN, "/foo")))).toBe(t("en", "msg.e19.text"));
  });

  it("callbacks: about, dev, unknown", async () => {
    const about = await send(callback(OLYA, "about"));
    expect(lastText(about)).toContain("<b>Lumi Beauty Studio</b>\n");
    expect(lastText(about)).toContain("📍 вул. Саксаганського, 41, Київ");
    expect(lastText(about)).toMatch(/🕐 Пн /);
    expect(buttons(sent(about)[0]).map((b) => b.text)).toEqual(["📍 Маршрут", "📅 Записатися"]);

    const dev = await send(callback(ANN, "dev"));
    expect(lastText(dev)).toContain("Want a bot like this for your business?");
    expect(buttons(sent(dev)[0]).map((b) => [b.text, b.url])).toEqual([
      ["Message on Telegram", "https://t.me/example_dev"],
      ["Freelancehunt", "https://freelancehunt.com/example"],
    ]);

    const unknown = await send(callback(ANN, "old:button"));
    expect(unknown.map((c) => c.method)).toEqual(["answerCallbackQuery"]);
  });

  it("groups are ignored", async () => {
    const update = command(OLYA, "/start");
    (update.message.chat as { type: string }).type = "group";
    expect(await send(update)).toEqual([]);
  });

  it("answers 200 even if Telegram fails (no endless resends)", async () => {
    tg.failWith = "Bad Request: chat not found";
    expect((await post(command(ANN, "/start"))).status).toBe(200);
  });

  it("JB-06 (send level): 403 → bot_blocked = 1; writing again clears it", async () => {
    await send(command(OLYA, "/start"));
    tg.fail = { code: 403, description: "Forbidden: bot was blocked by the user", times: 1 };
    await send(command(OLYA, "/help"));
    expect((await getUser(api.t.db, OLYA.id))?.botBlocked).toBe(true);
    await send(command(OLYA, "/help"));
    expect((await getUser(api.t.db, OLYA.id))?.botBlocked).toBe(false);
  });

  it("unknown Worker paths → 404", async () => {
    expect((await call(api.env, "GET", "/bot/webhook")).status).toBe(404);
  });
});

describe("send.ts", () => {
  const tgApi = () => new Api(BOT_TOKEN, { apiRoot: tg.apiRoot });

  it("403 → blocked, one attempt only", async () => {
    await send(command(OLYA, "/start")); // users row
    tg.calls.length = 0;
    tg.fail = { code: 403, description: "Forbidden: bot was blocked by the user" };
    expect(await sendMessage({ api: tgApi(), db: api.t.db }, OLYA.id, "hi")).toEqual({ ok: false, reason: "blocked" });
    expect(tg.calls.filter((c) => c.method === "sendMessage")).toHaveLength(1);
    expect((await getUser(api.t.db, OLYA.id))?.botBlocked).toBe(true);
  });

  it("429 with a short retry_after → waits and retries once", async () => {
    const waits: number[] = [];
    tg.fail = { code: 429, description: "Too Many Requests: retry after 3", retryAfter: 3, times: 1 };
    const res = await sendMessage({ api: tgApi(), db: api.t.db, sleep: async (ms) => void waits.push(ms) }, OLYA.id, "hi");
    expect(res.ok).toBe(true);
    expect(waits).toEqual([3000]);
    expect(tg.calls.filter((c) => c.method === "sendMessage")).toHaveLength(2);
  });

  it("429 with a long retry_after, or twice in a row → rate_limited, no endless loop", async () => {
    const waits: number[] = [];
    const deps = { api: tgApi(), db: api.t.db, sleep: async (ms: number) => void waits.push(ms) };
    tg.fail = { code: 429, description: "Too Many Requests", retryAfter: 30 };
    expect(await sendMessage(deps, OLYA.id, "hi")).toEqual({ ok: false, reason: "rate_limited", retryAfterS: 30 });
    expect(waits).toEqual([]);
    tg.fail = { code: 429, description: "Too Many Requests", retryAfter: 1 };
    expect(await sendMessage(deps, OLYA.id, "hi")).toEqual({ ok: false, reason: "rate_limited", retryAfterS: 1 });
    expect(waits).toEqual([1000]);
  });

  it("other errors → error, not thrown", async () => {
    tg.failWith = "Bad Request: chat not found";
    expect(await sendMessage({ api: tgApi(), db: api.t.db }, OLYA.id, "hi")).toEqual({ ok: false, reason: "error" });
  });
});
