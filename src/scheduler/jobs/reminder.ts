// MSG-R24 and MSG-R2 (F-C4).
import { formatTime, localAddress, servicesShort } from "../../core/format";
import { reminderVerdict } from "../../core/reminders";
import type { Env } from "../../env";
import { card, visitLines } from "../../bot/card";
import { reminderKeyboard } from "../../bot/keyboards";
import { t } from "../../texts/i18n";
import type { Visit } from "../load";
import type { Message, Prepared } from "../messages";

/** The message itself, whatever the time: «Надіслати нагадування зараз» in the demo uses it too. */
export function buildReminder(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Message | null {
  const { booking: b, tenant, user } = v;
  if (!user || user.botBlocked) return null;
  const lang = user.lang;
  const tz = tenant.timezone;
  const day = kind === "reminder24";
  const title = day ? t(lang, "msg.r24.title", { time: formatTime(b.startAt, tz, lang), salon_short: tenant.name }) : t(lang, "msg.r2.title", { salon_short: tenant.name });
  const quote = visitLines({ startAt: b.startAt, endAt: b.endAt, services: servicesShort(v.items, lang), master: v.masterName, address: localAddress(tenant, lang) }, tz, lang);
  return {
    tgId: user.tgId,
    text: card(title, quote, [day && t(lang, "msg.r24.text")]),
    kb: reminderKeyboard(env, lang, tenant, { id: b.id, kind, canMove: now < b.cancelDeadlineAt }),
  };
}

export function reminderMessage(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Prepared {
  const verdict = reminderVerdict(kind, v.booking, now, v.tenant.timezone);
  if (verdict === "send") return buildReminder(env, kind, v, now);
  return verdict === "skip" ? null : verdict;
}
