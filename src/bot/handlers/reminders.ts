// Buttons of MSG-R24 / MSG-R2 (F-C4): «Підтверджую», «Скасувати» → D-CANCEL inside the message. «Перенести» opens the
// Mini App straight on the choice of time.
import type { Bot } from "grammy";
import { formatDateShort, formatTime, servicesShort } from "../../core/format";
import { bookingItemsFor, confirmByClient, visitBookings } from "../../db/repos/bookings";
import { t } from "../../texts/i18n";
import { tenantOf, type BotContext } from "../context";
import { myKeyboard } from "../keyboards";
import { askCancel, cancelFromMessage, ownUpcoming, thankInMessage } from "./ownBooking";

export function registerReminders(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^r:(confirm|cancel|yes|back):(.{1,50})$/, async (ctx) => {
    const { deps, lang } = ctx.state;
    const action = ctx.match[1] as "confirm" | "cancel" | "yes" | "back";
    const id = ctx.match[2] as string;
    const tenant = await tenantOf(ctx);
    const booking = await ownUpcoming(ctx, tenant, id);
    if (!booking) return;
    if (action === "cancel") return askCancel(ctx, tenant, booking, "r");
    if (action === "yes") return cancelFromMessage(ctx, tenant, booking, "r");
    if (action === "confirm") {
      const visit = await visitBookings(deps.db, tenant.id, booking);
      await confirmByClient(
        deps.db,
        tenant.id,
        visit.map((b) => b.id),
        deps.now,
      );
      return thankInMessage(ctx, t(lang, "msg.reminder.thanks"));
    }
    // «Залишити»: «завтра» / «через 2 години» may be wrong by now, so the date is named.
    const items = (await bookingItemsFor(deps.db, tenant.id, [id])).get(id) ?? [];
    await ctx.answerCallbackQuery({ text: t(lang, "msg.reminder.thanks") });
    const when = { date: formatDateShort(booking.startAt, tenant.timezone, lang), time: formatTime(booking.startAt, tenant.timezone, lang) };
    await ctx.editMessageText(t(lang, "msg.start-back.next", { ...when, service_short: servicesShort(items, lang) }), { reply_markup: myKeyboard(deps.env, lang) });
  });
}
