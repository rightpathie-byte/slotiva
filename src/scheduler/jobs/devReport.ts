// MSG-REPORT (F-D6, 08-quality §4): yesterday in numbers, to the developer, from 09:00 Kyiv time, once a day.
import { botApi } from "../../bot/notify";
import { sendMessage } from "../../bot/send";
import { formatCount, formatDateShort, formatPrice } from "../../core/format";
import { logError } from "../../core/log";
import { addDays, dayRangeUtc, localDate, utcToLocal } from "../../core/time";
import type { Db } from "../../db/client";
import { claimReport, dayTotals, releaseReport } from "../daily";
import { getUser } from "../../db/repos/users";
import type { Env } from "../../env";
import { D1_ROWS_READ, D1_ROWS_WRITTEN, d1Usage } from "../../integrations/cloudflare";
import { t, type Lang } from "../../texts/i18n";
import { fits, type Counter } from "../budget";

const REPORT_MINUTE = 9 * 60;
/** Claim, reader's language, totals, Cloudflare, Telegram, a release. */
const REPORT_COST = 6;

const pct = (n: number, max: number) => Math.round((n / max) * 100);

async function reportText(env: Env, db: Db, lang: Lang, day: string, now: number): Promise<string> {
  const tz = env.DEFAULT_TIMEZONE;
  const window = dayRangeUtc(day, tz);
  const [n, usage] = await Promise.all([dayTotals(db, day, window), d1Usage(env, addDays(localDate(now, "UTC"), -1))]);
  const lines = [t(lang, "msg.report.title", { date: formatDateShort(window.from, tz, lang) })];
  if (env.MODE === "demo") lines.push(t(lang, "msg.report.sandboxes", { n: n.sandboxes }));
  lines.push(
    t(lang, "msg.report.bookings", { n: n.bookings }),
    t(lang, "msg.report.payments", { n: n.payments, amount: formatPrice(n.paidMinor, lang) }),
    t(lang, "msg.report.errors", { n: n.errors }),
  );
  if (usage === "off") lines.push(t(lang, "msg.report.d1-off"));
  else if (!usage) lines.push(t(lang, "msg.report.d1-fail"));
  else
    lines.push(
      t(lang, "msg.report.d1", {
        written: formatCount(usage.written, lang),
        written_max: formatCount(D1_ROWS_WRITTEN, lang),
        written_pct: pct(usage.written, D1_ROWS_WRITTEN),
        read: formatCount(usage.read, lang),
        read_max: formatCount(D1_ROWS_READ, lang),
        read_pct: pct(usage.read, D1_ROWS_READ),
      }),
    );
  return lines.join("\n");
}

export async function runDevReport(env: Env, db: Db, now: number, counter: Counter): Promise<void> {
  const tgId = Number(env.DEV_TELEGRAM_ID);
  if (!Number.isSafeInteger(tgId) || tgId <= 0) return;
  const local = utcToLocal(now, env.DEFAULT_TIMEZONE);
  if (local.minute < REPORT_MINUTE || !fits(counter, REPORT_COST)) return;
  const day = addDays(local.date, -1);
  if (!(await claimReport(db, day, now))) return;
  try {
    const lang = (await getUser(db, tgId))?.lang ?? "uk";
    const text = await reportText(env, db, lang, day, now);
    counter.n += 2; // Cloudflare and Telegram
    const res = await sendMessage({ api: botApi(env), db }, tgId, text);
    if (!res.ok && (res.reason === "rate_limited" || res.reason === "unavailable")) await releaseReport(db, day);
  } catch (e) {
    logError("cron", e, { kind: "devReport" });
    await releaseReport(db, day);
  }
}
