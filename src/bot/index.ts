// The Telegram bot (grammY, webhook mode). Stage 1: only /start with a Mini App button.
import { Bot, InlineKeyboard } from "grammy";
type BotInfo = NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"];
import type { Env } from "../env";
import { webAppUrl } from "../env";
import { langFromTelegram, t, type Lang } from "../texts/i18n";

/** Stage 1 stand-in for the salon name; from stage 2 it comes from the tenant in D1. */
export const DEFAULT_SALON_NAME = "Slotiva";

/** MSG-START text (pure — tested). */
export function startText(lang: Lang, firstName: string, salonName: string, mode: Env["MODE"]): string {
  const text = t(lang, "msg.start.text", { first_name: firstName, salon_name: salonName });
  return mode === "demo" ? `${text}\n\n${t(lang, "msg.start.demo")}` : text;
}

export function createBot(env: Env, botInfo?: BotInfo): Bot {
  const bot = new Bot(env.BOT_TOKEN, {
    botInfo,
    client: env.TELEGRAM_API_ROOT ? { apiRoot: env.TELEGRAM_API_ROOT } : undefined,
  });

  bot.command("start", async (ctx) => {
    const lang = langFromTelegram(ctx.from?.language_code);
    const keyboard = new InlineKeyboard().webApp(t(lang, "msg.start.book"), webAppUrl(env));
    await ctx.reply(startText(lang, ctx.from?.first_name ?? "", DEFAULT_SALON_NAME, env.MODE), {
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
  });

  return bot;
}
