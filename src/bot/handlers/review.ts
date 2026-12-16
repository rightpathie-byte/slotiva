// MSG-REVIEW (F-C6, C-10): a rating with one tap, then for 24 hours the client's next text message is the comment.
// A low rating reaches the admins at once, and once more with the comment if there is one.
import { InlineKeyboard, type Bot } from "grammy";
import { HOUR_MS } from "../../core/time";
import { dataSourceFor } from "../../data/source";
import { masterNameOf } from "../../data/types";
import { getBooking } from "../../db/repos/bookings";
import { addReview, addReviewComment } from "../../db/repos/reviews";
import { awaitComment, takeAwaited } from "../../db/repos/users";
import type { Booking, Tenant } from "../../db/schema";
import { t } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";
import { rebookKeyboard } from "../keyboards";
import { notify } from "../notify";
import { answerStale, ownBooking, removeButtons } from "./ownBooking";

const COMMENT_WAIT_MS = 24 * HOUR_MS;
const MAX_COMMENT = 500; // as in the Mini App (reviewSchema)
const isLow = (rating: number) => rating <= 3;

async function tellLow(ctx: BotContext, tenant: Tenant, booking: Booking, rating: number, comment: string | null): Promise<void> {
  const { deps, user } = ctx.state;
  if (isLow(rating)) await notify({ ...deps, tenant, source: dataSourceFor(deps.db, tenant, deps.now) }, { kind: "reviewLow", booking, rating, comment }, { tgId: user.tgId, as: "client" });
}

export function registerReview(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^rv:(.{1,50}):([1-5])$/, async (ctx) => {
    const { deps, user, lang } = ctx.state;
    const id = ctx.match[1] as string;
    const rating = Number(ctx.match[2]);
    const tenant = await tenantOf(ctx);
    const b = await ownBooking(ctx, tenant, id);
    if (!b || b.status !== "completed") return answerStale(ctx);
    const created = await addReview(deps.db, tenant.id, { bookingId: b.id, masterId: b.masterId, clientId: b.clientId, rating, comment: null }, deps.now);
    await ctx.answerCallbackQuery();
    if (!created) return removeButtons(ctx); // rated before: in the Mini App, or a double tap
    await awaitComment(deps.db, user.tgId, b.id, deps.now + COMMENT_WAIT_MS);
    const master = masterNameOf(await dataSourceFor(deps.db, tenant, deps.now).catalog(tenant), b.masterId);
    const kb = isLow(rating) ? new InlineKeyboard() : rebookKeyboard(deps.env, lang, b.id).row();
    kb.text(t(lang, "msg.review.skip"), `rvs:${b.id}`);
    await ctx.editMessageText(isLow(rating) ? t(lang, "msg.review.sorry") : t(lang, "msg.review.thanks", { master }), { reply_markup: kb });
    await tellLow(ctx, tenant, b, rating, null);
  });

  bot.callbackQuery(/^rvs:(.{1,50})$/, async (ctx) => {
    const { deps, user, lang } = ctx.state;
    await takeAwaited(deps.db, user.tgId, deps.now);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(t(lang, "msg.review.skipped")).catch(() => undefined);
  });

  bot.on("message:text", async (ctx, next) => {
    const { deps, user, lang } = ctx.state;
    const comment = ctx.message.text.trim().slice(0, MAX_COMMENT);
    if (!comment || comment.startsWith("/")) return next(); // an unknown command is not a comment
    const id = await takeAwaited(deps.db, user.tgId, deps.now);
    if (!id) return next();
    const tenant = await tenantOf(ctx);
    const rating = await addReviewComment(deps.db, tenant.id, id, comment);
    if (rating === null) return next();
    await reply(ctx, t(lang, "msg.review.comment-ok"), { reply_markup: rebookKeyboard(deps.env, lang, id) });
    const booking = await getBooking(deps.db, tenant.id, id);
    if (booking) await tellLow(ctx, tenant, booking, rating, comment);
  });
}
