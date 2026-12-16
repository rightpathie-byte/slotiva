// A client acting on their own upcoming booking from a message: what MSG-MASTER-CHANGED (F-A8) and the reminders
// (F-C4) share — the check, D-CANCEL / D-CANCEL-LATE inside the message, and the cancellation itself.
import { InlineKeyboard } from "grammy";
import { parseSettings } from "../../../shared/types";
import { cancelClientBooking } from "../../api/bookings";
import { ApiError } from "../../api/errors";
import { formatDateShort, formatPrice, formatTime } from "../../core/format";
import { cancellationOutcome } from "../../core/rules";
import { occupiesTime } from "../../core/slots";
import { dataSourceFor } from "../../data/source";
import { getBooking } from "../../db/repos/bookings";
import { getClient } from "../../db/repos/clients";
import { paidMinorOf } from "../../db/repos/payments";
import type { Booking, Tenant } from "../../db/schema";
import { payDeps, settleCancelled, tell } from "../../pay/reconcile";
import { queueSheetSync } from "../../scheduler/enqueue";
import { t } from "../../texts/i18n";
import type { BotContext } from "../context";
import { cancelAskKeyboard } from "../keyboards";
import { notify } from "../notify";

export async function removeButtons(ctx: BotContext): Promise<void> {
  await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
}

/** Thanks in a toast and, since a toast is easy to miss, under the message itself. The message keeps its formatting. */
export async function thankInMessage(ctx: BotContext, thanks: string, kb = new InlineKeyboard()): Promise<void> {
  await ctx.answerCallbackQuery({ text: thanks });
  const message = ctx.callbackQuery?.message;
  const text = message && "text" in message ? message.text : undefined;
  const line = `✅ ${thanks}`;
  const edit =
    text === undefined || text.endsWith(line) // too old for Telegram to show us, or a second tap
      ? ctx.editMessageReplyMarkup({ reply_markup: kb })
      : ctx.editMessageText(`${text}\n\n${line}`, { entities: message?.entities, reply_markup: kb });
  await edit.catch(() => undefined);
}

/** The booking if it is the sender's own; null otherwise. */
export async function ownBooking(ctx: BotContext, tenant: Tenant, id: string): Promise<Booking | null> {
  const { deps, user } = ctx.state;
  const booking = await getBooking(deps.db, tenant.id, id);
  const client = booking ? await getClient(deps.db, tenant.id, booking.clientId) : null;
  return booking && client?.tgId === user.tgId ? booking : null;
}

/** «Запис уже змінено…», and the buttons that no longer fit go away. */
export async function answerStale(ctx: BotContext): Promise<void> {
  await ctx.answerCallbackQuery({ text: t(ctx.state.lang, "msg.cancel-ask.stale") });
  await removeButtons(ctx);
}

/** The sender's booking while it can still be changed; otherwise the stale answer is given and null returned. */
export async function ownUpcoming(ctx: BotContext, tenant: Tenant, id: string): Promise<Booking | null> {
  const { now } = ctx.state.deps;
  const b = await ownBooking(ctx, tenant, id);
  if (b && b.startAt > now && occupiesTime(b.status, b.holdUntil, now)) return b;
  await answerStale(ctx);
  return null;
}

/** The message becomes the question, with what happens to the money. */
export async function askCancel(ctx: BotContext, tenant: Tenant, b: Booking, from: "mc" | "r"): Promise<void> {
  const { deps, lang } = ctx.state;
  const paidMinor = await paidMinorOf(deps.db, tenant.id, b.id);
  const o = cancellationOutcome({ by: "client", now: deps.now, cancelDeadlineAt: b.cancelDeadlineAt, paidMinor, unpaid: b.status === "pending_payment" });
  let text: string;
  if (o.lateCancel) {
    const N = parseSettings(tenant.settings).cancelDeadlineH;
    text = paidMinor > 0 ? t(lang, "msg.cancel-ask.late", { N, prepay: formatPrice(paidMinor, lang) }) : t(lang, "msg.cancel-ask.late-free", { N });
  } else {
    text = t(lang, "msg.cancel-ask.text", { date: formatDateShort(b.startAt, tenant.timezone, lang), time: formatTime(b.startAt, tenant.timezone, lang) });
    if (o.refundMinor > 0) text += `\n${t(lang, "msg.cancel-ask.refund", { prepay: formatPrice(o.refundMinor, lang) })}`;
  }
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text, { reply_markup: cancelAskKeyboard(lang, b.id, from) });
}

/** The client gets MSG-CANCELLED, the salon MSG-ADM-CANCEL and the master MSG-M-CANCEL. */
export async function cancelFromMessage(ctx: BotContext, tenant: Tenant, id: string): Promise<void> {
  const { deps, user } = ctx.state;
  try {
    const res = await cancelClientBooking({ db: deps.db, tenant, user, now: deps.now }, id);
    if (res.changed) {
      await queueSheetSync({ ...deps, tenant }, [id]);
      const pay = payDeps(deps.env, deps.db, deps.now);
      await tell(pay, tenant.id, await settleCancelled(pay, tenant.id, id));
    }
    await ctx.answerCallbackQuery();
    await removeButtons(ctx);
    if (res.changed) await notify({ ...deps, tenant, source: dataSourceFor(deps.db, tenant, deps.now) }, { kind: "cancelled", booking: res.booking, refundMinor: res.refundMinor }, { tgId: user.tgId, as: "client" });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    await answerStale(ctx);
  }
}
