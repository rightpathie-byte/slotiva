// A client acting on their own upcoming booking from a message: what MSG-MASTER-CHANGED (F-A8) and the reminders
// (F-C4) share — the check, D-CANCEL / D-CANCEL-LATE inside the message, and the cancellation itself.
import { InlineKeyboard } from "grammy";
import { parseSettings } from "../../../shared/types";
import { cancelClientBooking } from "../../api/bookings";
import { cancelClientVisit, visitCancelOutcome } from "../../api/visits";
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

/** A reminder speaks of the whole visit, «майстер змінився» — of one master's part of it. */
const isWhole = (b: Booking, from: "mc" | "r") => from === "r" && b.groupId !== null;

/** The message becomes the question, with what happens to the money. */
export async function askCancel(ctx: BotContext, tenant: Tenant, b: Booking, from: "mc" | "r"): Promise<void> {
  const { deps, user, lang } = ctx.state;
  let o: { late: boolean; paidMinor: number; refundMinor: number };
  if (isWhole(b, from)) o = await visitCancelOutcome({ db: deps.db, tenant, user, now: deps.now }, b);
  else {
    const paidMinor = await paidMinorOf(deps.db, tenant.id, b);
    const one = cancellationOutcome({ by: "client", now: deps.now, cancelDeadlineAt: b.cancelDeadlineAt, paidMinor, unpaid: b.status === "pending_payment" });
    o = { late: one.lateCancel, paidMinor, refundMinor: one.refundMinor };
  }
  const { paidMinor } = o;
  let text: string;
  if (o.late) {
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
export async function cancelFromMessage(ctx: BotContext, tenant: Tenant, b: Booking, from: "mc" | "r"): Promise<void> {
  const { deps, user } = ctx.state;
  const own = { db: deps.db, tenant, user, now: deps.now };
  const whole = isWhole(b, from);
  try {
    const res = whole ? await cancelClientVisit(own, b.id) : await cancelClientBooking(own, b.id).then((r) => ({ ...r, bookings: [r.booking] }));
    const booking = res.bookings[0] ?? b;
    if (res.changed) {
      await queueSheetSync(
        { ...deps, tenant },
        res.bookings.map((x) => x.id),
      );
      const pay = payDeps(deps.env, deps.db, deps.now);
      await tell(pay, tenant.id, await settleCancelled(pay, tenant.id, booking));
    }
    await ctx.answerCallbackQuery();
    await removeButtons(ctx);
    if (res.changed) await notify({ ...deps, tenant, source: dataSourceFor(deps.db, tenant, deps.now) }, { kind: "cancelled", booking, refundMinor: res.refundMinor, whole }, { tgId: user.tgId, as: "client" });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    await answerStale(ctx);
  }
}
