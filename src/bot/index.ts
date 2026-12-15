// The Telegram bot (grammY, webhook mode) — 06-architecture §8.2.
import { Bot } from "grammy";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { clock, loadState, type BotContext, type BotDeps } from "./context";
import { registerAdmin } from "./handlers/admin";
import { registerMasterChanged } from "./handlers/masterChanged";
import { registerCallbacks } from "./handlers/callbacks";
import { registerContact } from "./handlers/contact";
import { registerFallback } from "./handlers/fallback";
import { registerHelp } from "./handlers/help";
import { registerLang } from "./handlers/lang";
import { registerPayments } from "./handlers/payments";
import { registerReminders } from "./handlers/reminders";
import { registerReview } from "./handlers/review";
import { registerStart } from "./handlers/start";

export { startText } from "./handlers/start";

type BotInfo = NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"];

/**
 * getMe answer built from config: saves one Telegram round trip on every webhook call.
 * The bot id is the part of the token before ":".
 */
export function botInfoFromEnv(env: Pick<Env, "BOT_TOKEN" | "BOT_USERNAME">): BotInfo {
  return {
    id: Number(env.BOT_TOKEN.split(":")[0]) || 0,
    is_bot: true,
    first_name: "Slotiva",
    username: env.BOT_USERNAME,
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: true,
  } as BotInfo;
}

export function createBot(env: Env, over: Partial<Omit<BotDeps, "env">> = {}): Bot<BotContext> {
  const bot = new Bot<BotContext>(env.BOT_TOKEN, {
    botInfo: botInfoFromEnv(env),
    client: env.TELEGRAM_API_ROOT ? { apiRoot: env.TELEGRAM_API_ROOT } : undefined,
  });

  bot.use(async (ctx, next) => {
    const deps: BotDeps = { env, db: over.db ?? getDb(env.DB), now: over.now ?? clock.now(), sleep: over.sleep };
    const state = await loadState(ctx, deps);
    if (!state) return; // not a private chat with a person
    ctx.state = state;
    await next();
  });

  registerStart(bot);
  registerHelp(bot);
  registerLang(bot);
  registerContact(bot);
  registerAdmin(bot);
  registerMasterChanged(bot);
  registerPayments(bot);
  registerReminders(bot);
  registerReview(bot);
  registerCallbacks(bot);
  registerFallback(bot); // last

  return bot;
}
