import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { startText } from "../src/bot";
import type { Env } from "../src/env";
import { botCommands, langFromTelegram, t } from "../src/texts/i18n";
import { en } from "../src/texts/en";
import { uk } from "../src/texts/uk";
import { startFakeTelegram, type FakeTelegram } from "./helpers/fakeTelegram";

let tgApi: FakeTelegram;
beforeAll(async () => {
  tgApi = await startFakeTelegram();
});
afterAll(() => tgApi.close());

function env(): Env {
  return {
    MODE: "demo",
    PUBLIC_URL: "https://slotiva.example.workers.dev",
    BOT_USERNAME: "slotiva_bot",
    DEFAULT_TIMEZONE: "Europe/Kyiv",
    CONTACT_LINKS: "[]",
    INITIAL_ADMIN_IDS: "",
    PAYMENT_PROVIDER: "mono",
    DEV_TELEGRAM_ID: "",
    TELEGRAM_API_ROOT: tgApi.apiRoot,
    BOT_TOKEN: "1000:test-token",
    WEBHOOK_SECRET: "s3cret",
  } as Env;
}

function startUpdate(languageCode: string) {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      date: 0,
      chat: { id: 42, type: "private", first_name: "Оля" },
      from: { id: 42, is_bot: false, first_name: "Оля <3", language_code: languageCode },
      text: "/start",
      entities: [{ type: "bot_command", offset: 0, length: 6 }],
    },
  };
}

function post(body: unknown, secret?: string) {
  return app.request(
    "/bot/webhook",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}) },
      body: JSON.stringify(body),
    },
    env(),
  );
}

describe("texts", () => {
  it("uk and en have the same keys", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(uk).sort());
  });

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

  it("commands: /admin only in demo", () => {
    expect(botCommands("uk", "demo").map((c) => c.command)).toEqual(["start", "book", "my", "lang", "help", "admin"]);
    expect(botCommands("en", "production").map((c) => c.command)).not.toContain("admin");
  });
});

describe("POST /bot/webhook", () => {
  it("rejects a request without the secret", async () => {
    expect((await post(startUpdate("uk"))).status).toBe(401);
    expect((await post(startUpdate("uk"), "wrong")).status).toBe(401);
  });

  it("/start replies with MSG-START and a Mini App button", async () => {
    tgApi.calls.length = 0;
    const res = await post(startUpdate("uk"), "s3cret");
    expect(res.status).toBe(200);
    const send = tgApi.calls.find((c) => c.method === "sendMessage");
    expect(send?.body.chat_id).toBe(42);
    expect(send?.body.parse_mode).toBe("HTML");
    expect(String(send?.body.text)).toContain("Привіт, Оля &lt;3!");
    expect(send?.body.reply_markup).toEqual({
      inline_keyboard: [[{ text: "📅 Записатися", web_app: { url: "https://slotiva.example.workers.dev/" } }]],
    });
  });

  it("answers 200 even if Telegram fails (no endless resends)", async () => {
    tgApi.failWith = "Bad Request: chat not found";
    try {
      expect((await post(startUpdate("en"), "s3cret")).status).toBe(200);
    } finally {
      tgApi.failWith = null;
    }
  });

  it("unknown Worker paths → 404", async () => {
    expect((await app.request("/bot/webhook", { method: "GET" }, env())).status).toBe(404);
  });
});
