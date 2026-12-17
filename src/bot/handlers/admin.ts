// Staff in the bot: invite links (F-A6, A-12, AC-07) and the Approve / Decline buttons of MSG-ADM-PENDING (F-A9).
import { InlineKeyboard, type Bot } from "grammy";
import { parseSettings } from "../../../shared/types";
import { approve, salonCancel, type ActionCtx } from "../../api/admin/actions";
import { resolveRoles } from "../../api/auth";
import { ApiError } from "../../api/errors";
import { dataSourceFor } from "../../data/source";
import { getBooking, visitBookings } from "../../db/repos/bookings";
import { findInvite, redeemInvite } from "../../db/repos/invites";
import { addMembership, getTenant } from "../../db/repos/tenants";
import { webAppUrl } from "../../env";
import { payDeps, settleCancelled, tell } from "../../pay/reconcile";
import { queueSheetSync } from "../../scheduler/enqueue";
import { t } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";
import { notify } from "../notify";

/** /start inv_m_<token> | inv_a_<token>. The token itself names the salon; used once, valid 7 days. */
export async function redeem(ctx: BotContext, role: "master" | "admin", token: string): Promise<void> {
  const { deps, user, lang } = ctx.state;
  const inv = await findInvite(deps.db, token, deps.now);
  const tenant = inv && inv.role === role ? await getTenant(deps.db, inv.tenantId) : null;
  // Demo: every visitor lives in their own sandbox, so an invite works only for the sandbox's owner.
  const foreignDemo = tenant?.mode === "demo" && tenant.ownerTgId !== user.tgId;
  const fits = inv && tenant && !foreignDemo && (role === "admin" || inv.masterId !== null);
  // Used up only by the person it fits; of two at once, one gets it.
  if (!fits || !(await redeemInvite(deps.db, token, deps.now))) {
    await reply(ctx, t(lang, "msg.invite-bad.text"));
    return;
  }
  await addMembership(deps.db, tenant.id, user.tgId, role, inv.masterId);
  if (role === "master") {
    const catalog = await dataSourceFor(deps.db, tenant, deps.now).catalog(tenant);
    const master = catalog.masters.find((m) => m.id === inv.masterId)?.name ?? user.firstName;
    await reply(ctx, t(lang, "msg.invite-m.text", { master, salon_name: tenant.name }), {
      reply_markup: new InlineKeyboard().webApp(t(lang, "msg.invite-m.button"), webAppUrl(deps.env, "/master")),
    });
    return;
  }
  await reply(ctx, t(lang, "msg.invite-a.text", { salon_name: tenant.name }), {
    reply_markup: new InlineKeyboard().webApp(t(lang, "msg.invite-a.button"), webAppUrl(deps.env, "/admin")),
  });
}

export function registerAdmin(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^adm:(approve|decline):(.{1,64})$/, async (ctx) => {
    const { deps, user, lang } = ctx.state;
    const action = ctx.match[1] as "approve" | "decline";
    const id = ctx.match[2] as string;
    const tenant = await tenantOf(ctx);
    const roles = await resolveRoles(deps.db, deps.env, tenant, user.tgId);
    if (!roles.admin) {
      await ctx.answerCallbackQuery();
      return;
    }
    const actx: ActionCtx = { db: deps.db, tenant, settings: parseSettings(tenant.settings), source: dataSourceFor(deps.db, tenant, deps.now), now: deps.now };
    const booking = await getBooking(deps.db, tenant.id, id);
    let answer = t(lang, "msg.adm.stale");
    if (booking) {
      // The answer is for the whole visit, also when it is to several masters.
      const syncAll = async () => queueSheetSync({ ...deps, tenant }, (await visitBookings(deps.db, tenant.id, booking)).map((b) => b.id));
      try {
        if (action === "approve") {
          const done = await approve(actx, id, booking.version);
          await syncAll();
          await notify({ ...deps, tenant, source: actx.source }, { kind: "approved", booking: done }, { tgId: user.tgId, as: "admin" });
          answer = t(lang, "msg.adm.approved");
        } else {
          const res = await salonCancel(actx, id, booking.version, { declined: true });
          await syncAll();
          const pay = payDeps(deps.env, deps.db, deps.now);
          await tell(pay, tenant.id, await settleCancelled(pay, tenant.id, booking));
          if (res.booking) await notify({ ...deps, tenant, source: actx.source }, { kind: "declined", booking: res.booking, refundMinor: res.refundMinor }, { tgId: user.tgId, as: "admin" });
          answer = t(lang, "msg.adm.declined");
        }
      } catch (e) {
        if (!(e instanceof ApiError)) throw e; // not pending any more / changed meanwhile → "already changed"
      }
    }
    await ctx.answerCallbackQuery({ text: answer });
    // The action buttons go away; «Відкрити» stays.
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard().webApp(t(lang, "msg.adm.open"), webAppUrl(deps.env, `/admin/booking/${id}`)) }).catch(() => undefined);
  });
}
