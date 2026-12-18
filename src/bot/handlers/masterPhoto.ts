// A master's photo (A-06, F-A6): an admin of a real salon sends a picture to the bot and taps whose it is.
// Nothing is remembered in between: the question is a reply to the photo, so the tap brings the photo back with it.
// Only Telegram's file id is stored ("tg:<file_id>"); the picture itself is served by api/media.ts.
import { InlineKeyboard, type Bot } from "grammy";
import { resolveRoles } from "../../api/auth";
import { dataSourceFor } from "../../data/source";
import { setMasterPhoto } from "../../db/repos/catalogEdit";
import type { Tenant } from "../../db/schema";
import { t } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";

/** The biggest avatar is 96 px, ×3 on a dense screen. */
const MIN_SIDE = 288;

interface Size {
  file_id: string;
  width: number;
  height: number;
}

/** The smallest of Telegram's copies that is still sharp, else the biggest one. They come from small to big. */
export function pickSize<T extends Size>(sizes: readonly T[]): T | undefined {
  return sizes.find((s) => Math.min(s.width, s.height) >= MIN_SIDE) ?? sizes.at(-1);
}

/** The salon if the sender is an admin of a real one. The demo keeps its ready-made photos. */
async function adminSalon(ctx: BotContext): Promise<Tenant | null> {
  const { deps, user } = ctx.state;
  if (deps.env.MODE !== "production") return null;
  const tenant = await tenantOf(ctx);
  return (await resolveRoles(deps.db, deps.env, tenant, user.tgId)).admin ? tenant : null;
}

export function registerMasterPhoto(bot: Bot<BotContext>): void {
  bot.on("message:photo", async (ctx, next) => {
    const { deps, lang } = ctx.state;
    const tenant = await adminSalon(ctx);
    if (!tenant) return next();
    const { masters } = await dataSourceFor(deps.db, tenant, deps.now).catalog(tenant);
    if (masters.length === 0) return next();
    const kb = new InlineKeyboard();
    for (const m of masters) kb.text(m.name, `mp:${m.id}`).row();
    kb.text(t(lang, "msg.master-photo.cancel"), "mpc");
    await reply(ctx, t(lang, "msg.master-photo.text"), { reply_markup: kb, reply_parameters: { message_id: ctx.message.message_id } });
  });

  bot.callbackQuery("mpc", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(t(ctx.state.lang, "msg.master-photo.cancelled")).catch(() => undefined);
  });

  // mp = save the photo, mpx = take it away.
  bot.callbackQuery(/^(mpx?):(.{1,60})$/, async (ctx) => {
    const { deps, lang } = ctx.state;
    const remove = ctx.match[1] === "mpx";
    const id = ctx.match[2] as string;
    const tenant = await adminSalon(ctx); // checked again: the role may be gone since the question
    const message = ctx.callbackQuery.message;
    const sizes = message && "reply_to_message" in message ? message.reply_to_message?.photo : undefined;
    const file = pickSize(sizes ?? []);
    const name = tenant && (remove || file) ? await setMasterPhoto(deps.db, tenant.id, id, remove || !file ? null : `tg:${file.file_id}`) : null;
    await ctx.answerCallbackQuery();
    if (name === null) {
      await ctx.editMessageText(t(lang, "msg.master-photo.failed")).catch(() => undefined);
      return;
    }
    await ctx
      .editMessageText(t(lang, remove ? "msg.master-photo.removed" : "msg.master-photo.ok", { master: name }), {
        parse_mode: "HTML",
        reply_markup: remove ? undefined : new InlineKeyboard().text(t(lang, "msg.master-photo.remove"), `mpx:${id}`),
      })
      .catch(() => undefined);
  });
}
