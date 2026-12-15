// E19: any text the bot does not understand → «Я поки вмію лише записувати 🙂» + book button.
// A comment to a review is also plain text: review.ts takes it before this handler.
import type { Bot } from "grammy";
import { t } from "../../texts/i18n";
import { reply, type BotContext } from "../context";
import { bookKeyboard } from "../keyboards";

export async function sendFallback(ctx: BotContext): Promise<void> {
  const { deps, lang } = ctx.state;
  await reply(ctx, t(lang, "msg.e19.text"), { reply_markup: bookKeyboard(deps.env, lang, "/") });
}

/** Registered LAST: catches every message no other handler took. */
export function registerFallback(bot: Bot<BotContext>): void {
  bot.on("message", (ctx) => sendFallback(ctx));
}
