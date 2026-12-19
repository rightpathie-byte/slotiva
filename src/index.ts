// Worker entry: Hono routes for /bot, /api, /ics, /pay + the cron handler.
// Everything else (the Mini App) is served from static assets — see "assets" in wrangler.jsonc.
import { Hono } from "hono";
import { BotError, webhookCallback } from "grammy";
import { api, handleApiError } from "./api";
import { inBackground } from "./api/background";
import { clock } from "./api/context";
import { icsHandler } from "./api/ics";
import { telegramPhoto } from "./api/media";
import { createBot } from "./bot";
import { safeEqual } from "./core/crypto";
import { logError } from "./core/log";
import type { Env } from "./env";
import { payReturnPage } from "./pay/returnPage";
import { payWebhook } from "./pay/webhook";
import { runScheduled } from "./scheduler";
import { saveErrors } from "./scheduler/errors";

export const app = new Hono<{ Bindings: Env }>();

app.post("/bot/webhook", async (c) => {
  // Telegram sends the secret we gave it in setWebhook. Anything else is not Telegram.
  const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
  if (!c.env.WEBHOOK_SECRET || !safeEqual(secret, c.env.WEBHOOK_SECRET)) {
    return c.text("unauthorized", 401);
  }
  const bot = createBot(c.env, { later: (task) => inBackground(c, task) });
  try {
    return await webhookCallback(bot, "std/http")(c.req.raw);
  } catch (e) {
    // In webhook mode errors land here. Logged, then 200: with an error status Telegram would resend
    // the same update again and again and hold back every update after it.
    if (e instanceof BotError) {
      const kind = Object.keys(e.ctx.update).find((k) => k !== "update_id");
      logError("bot", e.error, { kind, userId: e.ctx.from?.id });
    } else {
      logError("bot", e);
    }
    return c.text("ok");
  }
});

// Mini App API (06-architecture §7) and the signed "Add to calendar" file.
app.route("/api", api);
app.get("/ics/:id", icsHandler);
app.get("/media/tg/:fileId", telegramPhoto);

// plata by mono: the signed webhook and the page the bank returns the client to (07-payments §6, §10).
app.post("/pay/:provider/webhook", payWebhook);
app.get("/pay/return", payReturnPage);

// Anything else that reached the Worker code (e.g. GET /bot/webhook) — not found.
app.all("*", (c) => c.text("not found", 404));

app.onError((err, c) => {
  if (new URL(c.req.url).pathname.startsWith("/api/")) return handleApiError(err, c);
  logError("worker", err, { kind: `${c.req.method} ${new URL(c.req.url).pathname}` });
  return c.json({ error: { code: "INTERNAL" } }, 500);
});

export default {
  async fetch(req, env, ctx) {
    const res = await app.fetch(req, env, ctx);
    ctx.waitUntil(saveErrors(env, clock.now()));
    return res;
  },
  // One cron `* * * * *` (docs/06-architecture.md §8.3).
  async scheduled(_event, env) {
    await runScheduled(env, clock.now());
    await saveErrors(env, clock.now());
  },
} satisfies ExportedHandler<Env>;
