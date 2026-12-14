// /lang → MSG-LANG; the choice is saved in users.lang (the Mini App reads the same field) — F-C7.
import type { Bot } from "grammy";
import { setUserLang } from "../../db/repos/users";
import { t, type Lang } from "../../texts/i18n";
import { reply, type BotContext } from "../context";
import { langKeyboard } from "../keyboards";

/** Saves the language (a write only if it changed) and returns the confirmation text. */
export async function chooseLang(ctx: BotContext, lang: Lang): Promise<string> {
  const { deps, user } = ctx.state;
  if (user.lang !== lang) await setUserLang(deps.db, user.tgId, lang);
  ctx.state.lang = lang;
  user.lang = lang;
  return t(lang, "msg.lang.done");
}

export function registerLang(bot: Bot<BotContext>): void {
  bot.command("lang", async (ctx) => {
    await reply(ctx, t(ctx.state.lang, "msg.lang.text"), { reply_markup: langKeyboard() });
  });
}
