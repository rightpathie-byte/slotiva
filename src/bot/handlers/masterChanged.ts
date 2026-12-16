// Buttons of MSG-MASTER-CHANGED (F-A8): «Підходить», «Скасувати» → D-CANCEL inside the message → «Скасувати запис».
// After a transfer the booking's free-cancellation deadline is its start, so the cancellation is never "late".
import { InlineKeyboard, type Bot } from "grammy";
import { webAppUrl } from "../../env";
import { t } from "../../texts/i18n";
import { tenantOf, type BotContext } from "../context";
import { masterChangedKeyboard } from "../keyboards";
import { askCancel, cancelFromMessage, ownUpcoming, thankInMessage } from "./ownBooking";

export function registerMasterChanged(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^mc:(ok|ask|back|cancel):(.{1,50})$/, async (ctx) => {
    const { deps, lang } = ctx.state;
    const action = ctx.match[1] as "ok" | "ask" | "back" | "cancel";
    const id = ctx.match[2] as string;
    const tenant = await tenantOf(ctx);
    const booking = await ownUpcoming(ctx, tenant, id);
    if (!booking) return;
    if (action === "ask") return askCancel(ctx, tenant, booking, "mc");
    if (action === "cancel") return cancelFromMessage(ctx, tenant, booking, "mc");
    const thanks = t(lang, "msg.master-changed.thanks");
    if (action === "ok") return thankInMessage(ctx, thanks, new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(deps.env, "/my")));
    await ctx.answerCallbackQuery({ text: thanks });
    await ctx.editMessageReplyMarkup({ reply_markup: masterChangedKeyboard(deps.env, lang, id) }).catch(() => undefined);
  });
}
