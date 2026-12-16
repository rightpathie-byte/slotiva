// «Оплачу на місці» under MSG-PAY-FAIL (E4). «Спробувати ще раз» is a plain link to the bank page.
import { InlineKeyboard, type Bot } from "grammy";
import { ApiError } from "../../api/errors";
import { dataSourceFor } from "../../data/source";
import { getBooking, visitBookings } from "../../db/repos/bookings";
import { getClient } from "../../db/repos/clients";
import { payOnsite } from "../../pay/invoice";
import { payDeps } from "../../pay/reconcile";
import { queueSheetSync } from "../../scheduler/enqueue";
import { t } from "../../texts/i18n";
import { tenantOf, type BotContext } from "../context";
import { notify } from "../notify";

export function registerPayments(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^pay:onsite:(.{1,50})$/, async (ctx) => {
    const { deps, user, lang } = ctx.state;
    const tenant = await tenantOf(ctx);
    const booking = await getBooking(deps.db, tenant.id, ctx.match[1] as string);
    const client = booking ? await getClient(deps.db, tenant.id, booking.clientId) : null;
    try {
      if (!booking || !client || client.tgId !== user.tgId) throw new ApiError("NOT_FOUND");
      const fresh = await payOnsite(payDeps(deps.env, deps.db, deps.now), tenant, booking, client);
      await ctx.answerCallbackQuery();
      const visit = await visitBookings(deps.db, tenant.id, fresh);
      await queueSheetSync(
        { ...deps, tenant },
        visit.map((b) => b.id),
      );
      await notify({ ...deps, tenant, source: dataSourceFor(deps.db, tenant, deps.now) }, { kind: "created", booking: fresh }, { tgId: user.tgId, as: "client" });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      await ctx.answerCallbackQuery({ text: t(lang, "msg.cancel-ask.stale") });
    }
    // Paid for, agreed or too late: neither button fits any more.
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
  });
}
