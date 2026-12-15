// MSG-R24 and MSG-R2 (F-C4).
import { formatTime, servicesShort } from "../../core/format";
import { reminderVerdict } from "../../core/reminders";
import type { Env } from "../../env";
import { reminderKeyboard } from "../../bot/keyboards";
import { t } from "../../texts/i18n";
import type { Visit } from "../load";
import type { Message, Prepared } from "../messages";

/** The message itself, whatever the time: «Надіслати нагадування зараз» in the demo uses it too. */
export function buildReminder(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Message | null {
  const { booking: b, tenant, user } = v;
  if (!user || user.botBlocked) return null;
  const lang = user.lang;
  const vars = { time: formatTime(b.startAt, tenant.timezone, lang), services_short: servicesShort(v.items, lang), salon_short: tenant.name, master: v.masterName };
  return {
    tgId: user.tgId,
    text: t(lang, kind === "reminder24" ? "msg.r24.text" : "msg.r2.text", vars),
    kb: reminderKeyboard(env, lang, tenant, { id: b.id, kind, canMove: now < b.cancelDeadlineAt }),
  };
}

export function reminderMessage(env: Env, kind: "reminder24" | "reminder2", v: Visit, now: number): Prepared {
  const verdict = reminderVerdict(kind, v.booking, now, v.tenant.timezone);
  if (verdict === "send") return buildReminder(env, kind, v, now);
  return verdict === "skip" ? null : verdict;
}
