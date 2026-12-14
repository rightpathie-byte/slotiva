// /help → MSG-HELP.
import type { Bot } from "grammy";
import { t } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";
import { helpKeyboard } from "../keyboards";

export function registerHelp(bot: Bot<BotContext>): void {
  bot.command("help", async (ctx) => {
    const { deps, lang } = ctx.state;
    const tenant = await tenantOf(ctx);
    await reply(ctx, t(lang, "msg.help.text", { salon_name: tenant.name }), { reply_markup: helpKeyboard(deps.env, lang) });
  });
}
