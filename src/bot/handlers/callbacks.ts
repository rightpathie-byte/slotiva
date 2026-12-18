// Inline buttons: «Про салон», «Хочу такого бота», language. The rest: admin, masterChanged, payments, reminders, review.
import type { Bot } from "grammy";
import { hoursSummary, localAddress } from "../../core/format";
import { dataSourceFor } from "../../data/source";
import { t, type Lang } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";
import { aboutKeyboard, CB, devKeyboard } from "../keyboards";
import { chooseLang } from "./lang";

async function sendAbout(ctx: BotContext): Promise<void> {
  const { deps, lang } = ctx.state;
  const tenant = await tenantOf(ctx);
  const catalog = await dataSourceFor(deps.db, tenant, deps.now).catalog(tenant);
  const lines = [t(lang, "msg.about.text", { salon_name: tenant.name, salon_description: lang === "uk" ? tenant.descriptionUk : tenant.descriptionEn }).trimEnd()]; // a new salon has no description yet
  const address = localAddress(tenant, lang);
  if (address) lines.push(t(lang, "msg.about.address", { address }));
  if (catalog.hours.length > 0) lines.push(t(lang, "msg.about.hours", { hours_summary: hoursSummary(catalog.hours, lang) }));
  await reply(ctx, lines.join("\n"), { reply_markup: aboutKeyboard(deps.env, lang, tenant) });
}

async function sendDev(ctx: BotContext): Promise<void> {
  const { deps, lang } = ctx.state;
  await reply(ctx, t(lang, "msg.dev.text"), { reply_markup: devKeyboard(deps.env, lang) });
}

export function registerCallbacks(bot: Bot<BotContext>): void {
  bot.callbackQuery(CB.about, async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendAbout(ctx);
  });
  bot.callbackQuery(CB.dev, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (ctx.state.deps.env.MODE === "demo") await sendDev(ctx);
  });
  bot.callbackQuery(/^lang:(uk|en)$/, async (ctx) => {
    const done = await chooseLang(ctx, ctx.match[1] as Lang);
    await ctx.answerCallbackQuery();
    // Replace the language picker with the confirmation (no new message).
    await ctx.editMessageText(done);
  });
  // A button from an old message or a later stage: just stop the spinner.
  bot.on("callback_query", (ctx) => ctx.answerCallbackQuery());
}
