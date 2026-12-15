// message:contact — the phone from WebApp.requestContact() or the attachment menu (06-architecture §7.2).
// Saved ONLY if it is the sender's own contact: anyone can forward someone else's card.
import type { Bot } from "grammy";
import { setUserPhone } from "../../db/repos/users";
import { t } from "../../texts/i18n";
import { reply, type BotContext } from "../context";
import { sendFallback } from "./fallback";

/** "380501234567" → "+380501234567". Digits only, 7–15 of them (E.164); anything else → null. */
export function normalizePhone(raw: string): string | null {
  let digits = raw.replace(/[\s()+-]/g, "");
  // The admin types Ukrainian numbers the local way: 067 123 45 67 → +380671234567.
  if (!raw.includes("+") && /^0\d{9}$/.test(digits)) digits = `38${digits}`;
  return /^\d{7,15}$/.test(digits) ? `+${digits}` : null;
}

export function registerContact(bot: Bot<BotContext>): void {
  bot.on("message:contact", async (ctx) => {
    const contact = ctx.message.contact;
    const phone = normalizePhone(contact.phone_number);
    if (contact.user_id !== ctx.from.id || !phone) return sendFallback(ctx);
    const { deps, user, lang } = ctx.state;
    if (user.phone !== phone) await setUserPhone(deps.db, user.tgId, phone);
    await reply(ctx, t(lang, "msg.contact-ok.text"));
  });
}
