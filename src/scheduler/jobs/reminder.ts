// MSG-R24 and MSG-R2 (F-C4).
import { formatDateFull, formatTime, localAddress, servicesShort } from "../../core/format";
import { reminderVerdict } from "../../core/reminders";
import type { Env } from "../../env";
import { diffDays, localDate } from "../../core/time";
import { card, partsLines } from "../../bot/card";
import { reminderKeyboard } from "../../bot/keyboards";
import { t } from "../../texts/i18n";
import type { Visit } from "../load";
import type { Message, Prepared } from "../messages";

const sameDay = (v: Visit) => v.others.filter((o) => localDate(o.booking.startAt, v.tenant.timezone) === localDate(v.booking.startAt, v.tenant.timezone));

/** The message itself, whatever the time: «Надіслати нагадування зараз» in the demo uses it too. */
export function buildReminder(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Message | null {
  const { booking: b, tenant, user } = v;
  if (!user || user.botBlocked) return null;
  const lang = user.lang;
  const tz = tenant.timezone;
  const day = kind === "reminder24";
  // A visit to several masters is one visit: one message about all of them that day.
  const parts = [{ booking: b, items: v.items, masterName: v.masterName }, ...sameDay(v)]
    .sort((x, y) => x.booking.startAt - y.booking.startAt)
    .map((p) => ({ startAt: p.booking.startAt, endAt: p.booking.endAt, services: servicesShort(p.items, lang), master: p.masterName }));
  // Sent by the clock it is always «завтра»; by the demo's button the visit may be on any day.
  const ahead = diffDays(localDate(now, tz), localDate(b.startAt, tz));
  const words = { time: formatTime(b.startAt, tz, lang), salon_short: tenant.name };
  const title = !day
    ? t(lang, "msg.r2.title", { salon_short: tenant.name })
    : ahead === 1
      ? t(lang, "msg.r24.title", words)
      : ahead === 0
        ? t(lang, "msg.r24.title.today", words)
        : t(lang, "msg.r24.title.date", { ...words, date: formatDateFull(b.startAt, tz, lang) });
  const quote = partsLines(parts, localAddress(tenant, lang), tz, lang);
  return {
    tgId: user.tgId,
    text: card(title, quote, [day && t(lang, "msg.r24.text")]),
    kb: reminderKeyboard(env, lang, tenant, { id: b.id, kind, canMove: now < b.cancelDeadlineAt }),
  };
}

export function reminderMessage(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Prepared {
  // Told with the first master of the day already. If that booking is cancelled or moved, the next one speaks for itself.
  if (sameDay(v).some((o) => o.booking.startAt < v.booking.startAt)) return null;
  const verdict = reminderVerdict(kind, v.booking, now, v.tenant.timezone);
  if (verdict === "send") return buildReminder(env, kind, v, now);
  return verdict === "skip" ? null : verdict;
}
