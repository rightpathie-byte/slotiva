// /start (+ deep links), /book, /my, /admin — docs/04-flows.md §1, F-C1.
import type { Bot } from "grammy";
import { formatDateShort, formatTime } from "../../core/format";
import { bookingItemsFor, clientBookings } from "../../db/repos/bookings";
import { findClientByTg } from "../../db/repos/clients";
import type { Tenant } from "../../db/schema";
import { t, type Lang } from "../../texts/i18n";
import { reply, tenantOf, type BotContext } from "../context";
import { adminKeyboard, bookKeyboard, myKeyboard, startKeyboard } from "../keyboards";
import { redeem } from "./admin";
import { sendFallback } from "./fallback";

/** Deep-link payloads that open a Mini App screen by id: the Mini App resolves `#/go/<payload>` (stage 5). */
const ID_LINK_RE = /^(rebook|resch|bk)_[A-Za-z0-9-]{1,64}$/;
/** inv_m_<token> / inv_a_<token> (F-A6). */
const INVITE_RE = /^inv_(m|a)_([A-Za-z0-9_-]{8,64})$/;

/** MSG-START text (pure — tested). */
export function startText(lang: Lang, firstName: string, salonName: string, mode: "demo" | "production"): string {
  const text = t(lang, "msg.start.text", { first_name: firstName, salon_name: salonName });
  return mode === "demo" ? `${text}\n\n${t(lang, "msg.start.demo")}` : text;
}

/** MSG-START-BACK text: welcome + the nearest upcoming booking, if any. */
async function startBackText(ctx: BotContext, tenant: Tenant): Promise<string> {
  const { deps, user, lang } = ctx.state;
  const lines = [t(lang, "msg.start-back.text", { first_name: user.firstName })];
  const client = await findClientByTg(deps.db, tenant.id, user.tgId);
  const next = client ? (await clientBookings(deps.db, tenant.id, client.id, "upcoming", deps.now, 1))[0] : undefined;
  if (next) {
    const items = (await bookingItemsFor(deps.db, tenant.id, [next.id])).get(next.id) ?? [];
    const first = items[0];
    const name = first ? (lang === "uk" ? first.nameUk : first.nameEn) : "";
    const service = items.length > 1 ? `${name} +${items.length - 1}` : name;
    lines.push(
      t(lang, "msg.start-back.next", {
        date: formatDateShort(next.startAt, tenant.timezone, lang),
        time: formatTime(next.startAt, tenant.timezone, lang),
        service_short: service,
      }),
    );
  }
  return lines.join("\n");
}

async function sendStart(ctx: BotContext): Promise<void> {
  const { deps, user, lang, isNewUser } = ctx.state;
  const tenant = await tenantOf(ctx);
  const text = isNewUser ? startText(lang, user.firstName, tenant.name, deps.env.MODE) : await startBackText(ctx, tenant);
  await reply(ctx, text, { reply_markup: startKeyboard(deps.env, lang) });
}

export async function sendBook(ctx: BotContext, path?: string): Promise<void> {
  const { deps, lang } = ctx.state;
  await reply(ctx, t(lang, "msg.book.text"), { reply_markup: bookKeyboard(deps.env, lang, path) });
}

export async function sendMy(ctx: BotContext, path?: string): Promise<void> {
  const { deps, lang } = ctx.state;
  await reply(ctx, t(lang, "msg.my.text"), { reply_markup: myKeyboard(deps.env, lang, path) });
}

async function sendAdmin(ctx: BotContext): Promise<void> {
  const { deps, lang } = ctx.state;
  if (deps.env.MODE !== "demo") return sendFallback(ctx); // no /admin command in production
  await tenantOf(ctx); // makes sure the sandbox (and the admin membership) exists
  await reply(ctx, t(lang, "msg.admin.text"), { reply_markup: adminKeyboard(deps.env, lang) });
}

export function registerStart(bot: Bot<BotContext>): void {
  bot.command("start", async (ctx) => {
    const payload = ctx.match.trim();
    if (payload === "book") return sendBook(ctx);
    if (payload === "my") return sendMy(ctx);
    if (payload === "admin" && ctx.state.deps.env.MODE === "demo") return sendAdmin(ctx);
    if (ID_LINK_RE.test(payload)) {
      const path = `/go/${payload}`;
      return payload.startsWith("bk_") ? sendMy(ctx, path) : sendBook(ctx, path);
    }
    const inv = INVITE_RE.exec(payload);
    if (inv) return redeem(ctx, inv[1] === "m" ? "master" : "admin", inv[2] as string);
    return sendStart(ctx); // anything unknown — the main menu

  });
  bot.command("book", (ctx) => sendBook(ctx));
  bot.command("my", (ctx) => sendMy(ctx));
  bot.command("admin", (ctx) => sendAdmin(ctx));
}
