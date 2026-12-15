// MSG-REVIEW (F-C6): two hours after a completed visit.
import { reviewVerdict } from "../../core/reminders";
import type { ScheduledJob } from "../../db/schema";
import { reviewKeyboard } from "../../bot/keyboards";
import { t } from "../../texts/i18n";
import type { Visit } from "../load";
import type { Prepared } from "../messages";

export function reviewMessage(job: ScheduledJob, v: Visit, now: number): Prepared {
  const { user } = v;
  if (!user || user.botBlocked) return null;
  const verdict = reviewVerdict({ ...v.booking, reviewed: v.reviewed }, job.runAt, now);
  if (verdict === "skip") return null;
  if (verdict !== "send") return verdict;
  return { tgId: user.tgId, text: t(user.lang, "msg.review.text", { master: v.masterName }), kb: reviewKeyboard(v.booking.id) };
}
