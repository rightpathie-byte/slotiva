// Inline keyboards of bot messages (docs/04-flows.md). `web_app` buttons open the Mini App on a hash route.
import { InlineKeyboard } from "grammy";
import type { Tenant } from "../db/schema";
import { webAppUrl, type Env } from "../env";
import { t, type Lang } from "../texts/i18n";

/** callback_data values. Later stages add r:…, rv:…, adm:… (06-architecture §8.2). */
export const CB = {
  about: "about",
  dev: "dev",
  lang: (lang: Lang) => `lang:${lang}`,
} as const;

type UrlEnv = Pick<Env, "PUBLIC_URL" | "MODE">;

/** MSG-START / MSG-START-BACK. */
export function startKeyboard(env: UrlEnv, lang: Lang): InlineKeyboard {
  const kb = new InlineKeyboard()
    .webApp(t(lang, "msg.start.book"), webAppUrl(env))
    .row()
    .webApp(t(lang, "msg.start.my"), webAppUrl(env, "/my"))
    .text(t(lang, "msg.start.about"), CB.about);
  if (env.MODE === "demo") {
    kb.row().webApp(t(lang, "msg.start.admin"), webAppUrl(env, "/admin")).row().text(t(lang, "msg.start.dev"), CB.dev);
  }
  return kb;
}

/** One Mini App button: «📅 Записатися» → `path` (the home screen unless a deep link names one, decision #51). */
export function bookKeyboard(env: UrlEnv, lang: Lang, path = "/"): InlineKeyboard {
  return new InlineKeyboard().webApp(t(lang, "msg.start.book"), webAppUrl(env, path));
}

/** «Мої записи» → `path`. */
export function myKeyboard(env: UrlEnv, lang: Lang, path = "/my"): InlineKeyboard {
  return new InlineKeyboard().webApp(t(lang, "msg.start.my"), webAppUrl(env, path));
}

/** MSG-HELP: book + about. */
export function helpKeyboard(env: UrlEnv, lang: Lang): InlineKeyboard {
  return bookKeyboard(env, lang, "/").text(t(lang, "msg.start.about"), CB.about);
}

/** MSG-ADMIN (demo). */
export function adminKeyboard(env: UrlEnv, lang: Lang): InlineKeyboard {
  return new InlineKeyboard().webApp(t(lang, "msg.start.admin"), webAppUrl(env, "/admin"));
}

/** «Відкрити» under the master's messages → their schedule. */
export function masterOpenKeyboard(env: UrlEnv, lang: Lang): InlineKeyboard {
  return new InlineKeyboard().webApp(t(lang, "msg.adm.open"), webAppUrl(env, "/master"));
}

/** Google Maps link: coordinates if known, else the address. */
export function directionsUrl(tenant: Pick<Tenant, "lat" | "lng" | "address">): string | null {
  const query = tenant.lat !== null && tenant.lng !== null ? `${tenant.lat},${tenant.lng}` : tenant.address;
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

/** tenants.instagram may be "@name", "name" or a full URL. */
export function instagramUrl(value: string | null): string | null {
  if (!value?.trim()) return null;
  const v = value.trim();
  return /^https?:\/\//.test(v) ? v : `https://instagram.com/${encodeURIComponent(v.replace(/^@/, ""))}`;
}

/** MSG-ABOUT: directions, Instagram (if set), book. */
export function aboutKeyboard(env: UrlEnv, lang: Lang, tenant: Pick<Tenant, "lat" | "lng" | "address" | "instagram">): InlineKeyboard {
  const kb = new InlineKeyboard();
  const maps = directionsUrl(tenant);
  if (maps) kb.url(t(lang, "msg.about.directions"), maps);
  const ig = instagramUrl(tenant.instagram);
  if (ig) kb.url(t(lang, "msg.about.instagram"), ig);
  return kb.row().webApp(t(lang, "msg.about.book"), webAppUrl(env));
}

/** MSG-MASTER-CHANGED (F-A8): «Підходить» · «Обрати інший час»↗ · «Скасувати». */
export function masterChangedKeyboard(env: UrlEnv, lang: Lang, bookingId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "msg.master-changed.ok"), `mc:ok:${bookingId}`)
    .row()
    .webApp(t(lang, "msg.other-time"), webAppUrl(env, `/go/resch_${bookingId}`))
    .row()
    .text(t(lang, "msg.master-changed.cancel"), `mc:ask:${bookingId}`);
}

/** D-CANCEL inside the message: «Скасувати запис» · «Залишити». `from`: which handler asked. */
export function cancelAskKeyboard(lang: Lang, bookingId: string, from: "mc" | "r"): InlineKeyboard {
  return new InlineKeyboard().text(t(lang, "msg.cancel-ask.yes"), from === "mc" ? `mc:cancel:${bookingId}` : `r:yes:${bookingId}`).row().text(t(lang, "msg.cancel-ask.no"), from === "mc" ? `mc:back:${bookingId}` : `r:back:${bookingId}`);
}

/**
 * MSG-R24: «Підтверджую» · «Перенести»↗ · «Скасувати». MSG-R2: «Маршрут» · the same two.
 * After the deadline the client can no longer move the visit: no «Перенести» (F-C4).
 */
export function reminderKeyboard(
  env: UrlEnv,
  lang: Lang,
  tenant: Pick<Tenant, "lat" | "lng" | "address">,
  b: { id: string; kind: "reminder24" | "reminder2"; canMove: boolean },
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const maps = directionsUrl(tenant);
  if (b.kind === "reminder24") kb.text(t(lang, "msg.r24.confirm"), `r:confirm:${b.id}`).row();
  else if (maps) kb.url(t(lang, "msg.booked.directions"), maps).row();
  if (b.canMove) kb.webApp(t(lang, "msg.reminder.reschedule"), webAppUrl(env, `/go/resch_${b.id}`));
  return kb.text(t(lang, "msg.reminder.cancel"), `r:cancel:${b.id}`);
}

/** MSG-REVIEW: five ratings in one row. */
export function reviewKeyboard(bookingId: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (let n = 1; n <= 5; n++) kb.text(t("uk", "msg.review.rate", { n }), `rv:${bookingId}:${n}`);
  return kb;
}

/** «Записатися знову» → the same services and master, straight to the time (C-11). */
export function rebookKeyboard(env: UrlEnv, lang: Lang, bookingId: string): InlineKeyboard {
  return new InlineKeyboard().webApp(t(lang, "msg.cancelled.again"), webAppUrl(env, `/go/rebook_${bookingId}`));
}

/** MSG-LANG. */
export function langKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text(t("uk", "msg.lang.uk"), CB.lang("uk")).text(t("en", "msg.lang.en"), CB.lang("en"));
}

export interface ContactLink {
  label: string;
  url: string;
}

/** CONTACT_LINKS (06-architecture §12): JSON `[{label, url}]`. Bad JSON or items → empty list. */
export function parseContactLinks(raw: string | undefined): ContactLink[] {
  try {
    const value: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(
      (x): x is ContactLink => typeof x === "object" && x !== null && typeof x.label === "string" && typeof x.url === "string" && /^https:\/\//.test(x.url),
    );
  } catch {
    return [];
  }
}

/** MSG-DEV: one button per contact link; the "Telegram" one gets the localized «Написати в Telegram». */
export function devKeyboard(env: Pick<Env, "CONTACT_LINKS">, lang: Lang): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const link of parseContactLinks(env.CONTACT_LINKS)) {
    kb.url(link.label.toLowerCase() === "telegram" ? t(lang, "msg.dev.telegram") : link.label, link.url).row();
  }
  return kb;
}
