// Buttons of MSG-MASTER-CHANGED (F-A8): «Підходить», «Скасувати» → D-CANCEL inside the message → «Скасувати запис».
// After a transfer the booking's free-cancellation deadline is its start, so the cancellation is never "late".
import { InlineKeyboard, type Bot } from "grammy";
import { cancelClientBooking } from "../../api/bookings";
import { ApiError } from "../../api/errors";
import { formatDateShort, formatTime } from "../../core/format";
import { occupiesTime } from "../../core/slots";
import { dataSourceFor } from "../../data/source";
import { getBooking } from "../../db/repos/bookings";
import { getClient } from "../../db/repos/clients";
import { webAppUrl } from "../../env";
import { payDeps, settleCancelled, tell } from "../../pay/reconcile";
import { queueSheetSync } from "../../scheduler/enqueue";
import { t } from "../../texts/i18n";
import { tenantOf, type BotContext } from "../context";
import { cancelAskKeyboard, masterChangedKeyboard } from "../keyboards";
import { notify } from "../notify";

export function registerMasterChanged(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^mc:(ok|ask|back|cancel):(.{1,50})$/, async (ctx) => {
    const { deps, user, lang } = ctx.state;
    const action = ctx.match[1] as "ok" | "ask" | "back" | "cancel";
    const id = ctx.match[2] as string;
    const tenant = await tenantOf(ctx);
    const booking = await getBooking(deps.db, tenant.id, id);
    const client = booking ? await getClient(deps.db, tenant.id, booking.clientId) : null;
    const mine = booking && client?.tgId === user.tgId;
    if (!mine || booking.startAt <= deps.now || !occupiesTime(booking.status, booking.holdUntil, deps.now)) {
      await ctx.answerCallbackQuery({ text: t(lang, "msg.cancel-ask.stale") });
      await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
      return;
    }
    if (action === "ok") {
      await ctx.answerCallbackQuery({ text: t(lang, "msg.master-changed.thanks") });
      await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(deps.env, "/my")) }).catch(() => undefined);
      return;
    }
    if (action === "ask") {
      await ctx.answerCallbackQuery();
      const when = { date: formatDateShort(booking.startAt, tenant.timezone, lang), time: formatTime(booking.startAt, tenant.timezone, lang) };
      await ctx.editMessageText(t(lang, "msg.cancel-ask.text", when), { reply_markup: cancelAskKeyboard(lang, id) });
      return;
    }
    const source = dataSourceFor(deps.db, tenant);
    if (action === "back") {
      await ctx.answerCallbackQuery({ text: t(lang, "msg.master-changed.thanks") });
      await ctx.editMessageReplyMarkup({ reply_markup: masterChangedKeyboard(deps.env, lang, id) }).catch(() => undefined);
      return;
    }
    try {
      const res = await cancelClientBooking({ db: deps.db, tenant, user, now: deps.now }, id);
      if (res.changed) await queueSheetSync({ ...deps, tenant }, [id]);
      const pay = payDeps(deps.env, deps.db, deps.now);
      if (res.changed) await tell(pay, tenant.id, await settleCancelled(pay, tenant.id, id));
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
      // The client gets MSG-CANCELLED, the salon MSG-ADM-CANCEL and the master MSG-M-CANCEL.
      if (res.changed) await notify({ ...deps, tenant, source }, { kind: "cancelled", booking: res.booking, refundMinor: res.refundMinor }, { tgId: user.tgId, as: "client" });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      await ctx.answerCallbackQuery({ text: t(lang, "msg.cancel-ask.stale") });
    }
  });
}
