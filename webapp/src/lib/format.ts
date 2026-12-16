// Mini App formats (docs/04-flows.md §0): dates, time, prices, durations — always in the SALON's time zone.
// Pure functions; date math goes through src/core/time.ts (CLAUDE.md), short names reuse src/core/format.ts.
import type { Lang } from "../../../shared/types";
import { formatDateShort, formatMinute, formatTime } from "../../../src/core/format";
import { addDays, diffDays, utcToLocal, weekday } from "../../../src/core/time";
import { MONTH_SHORT, WEEKDAY_SHORT } from "../../../src/texts/formats";
import { MONTH_GENITIVE, MONTH_TITLE, TZ_CITY, WEEKDAY_FULL } from "../texts/formats";
import { en } from "../texts/en";
import { uk } from "../texts/uk";

// Words straight from the dictionaries: this file stays free of React/Telegram, so tests can import it.
const WORDS = { uk, en };
const text = (lang: Lang, key: "u.uah" | "u.h" | "u.min" | "rel.today" | "rel.tomorrow" | "rel.today.low" | "rel.tomorrow.low") => WORDS[lang][key];

export { formatDateShort as dateShort, formatTime as time, formatMinute as minute };

const NBSP = " ";

/** `{price}`: 450 грн · 1 100 грн / 450 UAH · 1,100 UAH. Kopiyky are shown only when not whole. */
export function price(minor: number, lang: Lang): string {
  const whole = minor % 100 === 0;
  const n = new Intl.NumberFormat(lang === "uk" ? "uk-UA" : "en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
    .format(minor / 100)
    .replace(/\s/g, NBSP);
  return `${n}${NBSP}${text(lang, "u.uah")}`;
}

/** `{duration}`: 1 год 30 хв · 45 хв · 2 год / 1 h 30 min · 45 min · 2 h. */
export function duration(minutes: number, lang: Lang): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h}${NBSP}${text(lang, "u.h")}`);
  if (m || !h) parts.push(`${m}${NBSP}${text(lang, "u.min")}`);
  return parts.join(" ");
}

/** Rating average: 4,9 / 4.9. */
export function rating(avg: number, lang: Lang): string {
  return avg.toFixed(1).replace(".", lang === "uk" ? "," : ".");
}

/** `{date_full}`: п'ятниця, 19 грудня / Friday, December 19. */
export function dateFull(ms: number, tz: string, lang: Lang): string {
  const l = utcToLocal(ms, tz);
  const month = Number(l.date.slice(5, 7)) - 1;
  const day = Number(l.date.slice(8, 10));
  const wd = WEEKDAY_FULL[lang][l.weekday];
  const mon = MONTH_GENITIVE[lang][month];
  return lang === "uk" ? `${wd}, ${day} ${mon}` : `${wd}, ${mon} ${day}`;
}

/** `{time_range}`: 14:30–16:00 / 2:30–4:00 PM. */
export function timeRange(startMs: number, endMs: number, tz: string, lang: Lang): string {
  const a = formatTime(startMs, tz, lang);
  const b = formatTime(endMs, tz, lang);
  if (lang === "en" && a.slice(-2) === b.slice(-2)) return `${a.slice(0, -3)}–${b}`;
  return `${a}–${b}`;
}

/** Today's local date in the salon's zone. */
export function todayIn(tz: string, now = Date.now()): string {
  return utcToLocal(now, tz).date;
}

/** Quick slot label: «Сьогодні, 17:00» · «Завтра, 10:30» · «пт, 19 груд, 14:30». */
export function slotLabel(ms: number, tz: string, lang: Lang, now = Date.now()): string {
  const d = diffDays(todayIn(tz, now), utcToLocal(ms, tz).date);
  const day = d === 0 ? text(lang, "rel.today") : d === 1 ? text(lang, "rel.tomorrow") : formatDateShort(ms, tz, lang);
  return `${day}, ${formatTime(ms, tz, lang)}`;
}

/** {day} inside a sentence: «завтра» · «сб, 19 груд». */
export function dayWord(ms: number, tz: string, lang: Lang, now = Date.now()): string {
  const d = diffDays(todayIn(tz, now), utcToLocal(ms, tz).date);
  return d === 0 ? text(lang, "rel.today.low") : d === 1 ? text(lang, "rel.tomorrow.low") : formatDateShort(ms, tz, lang);
}

/** «завтра, 10:00» — on buttons. */
export function slotPhrase(ms: number, tz: string, lang: Lang, now = Date.now()): string {
  return `${dayWord(ms, tz, lang, now)}, ${formatTime(ms, tz, lang)}`;
}

/** The date above a big time: «завтра, чт 17 грудня» · «пн, 21 грудня» / «tomorrow, Thu, December 17». */
export function dateLong(ms: number, tz: string, lang: Lang, now = Date.now()): string {
  const l = utcToLocal(ms, tz);
  const near = diffDays(todayIn(tz, now), l.date) <= 1;
  const wd = WEEKDAY_SHORT[lang][l.weekday];
  const mon = MONTH_GENITIVE[lang][Number(l.date.slice(5, 7)) - 1];
  const day = Number(l.date.slice(8, 10));
  if (lang === "en") return `${near ? `${dayWord(ms, tz, lang, now)}, ` : ""}${wd}, ${mon} ${day}`;
  return near ? `${dayWord(ms, tz, lang, now)}, ${wd} ${day} ${mon}` : `${wd}, ${day} ${mon}`;
}

/** A local date "YYYY-MM-DD" as {date} (пт, 19 груд / Fri, Dec 19) — for days, not moments. */
export function dateShortOf(date: string, lang: Lang): string {
  const wd = WEEKDAY_SHORT[lang][weekday(date)];
  const mon = MONTH_SHORT[lang][Number(date.slice(5, 7)) - 1];
  const day = Number(date.slice(8, 10));
  return lang === "uk" ? `${wd}, ${day} ${mon}` : `${wd}, ${mon} ${day}`;
}

/** «14–20 груд» · «28 груд – 3 січ» / «Dec 14–20» · «Dec 28 – Jan 3». */
export function dateSpan(from: string, to: string, lang: Lang): string {
  const part = (d: string) => ({ day: Number(d.slice(8, 10)), month: MONTH_SHORT[lang][Number(d.slice(5, 7)) - 1] ?? "" });
  const [a, b] = [part(from), part(to)];
  const one = (p: { day: number; month: string }) => (lang === "uk" ? `${p.day} ${p.month}` : `${p.month} ${p.day}`);
  if (from === to) return one(a);
  if (a.month !== b.month) return `${one(a)} – ${one(b)}`;
  return lang === "uk" ? `${a.day}–${b.day} ${b.month}` : `${a.month} ${a.day}–${b.day}`;
}

/** Day strip cell: weekday above the circle and the day number. */
export function dayCell(date: string, lang: Lang): { weekday: string; day: number } {
  return { weekday: WEEKDAY_SHORT[lang][weekday(date)] ?? "", day: Number(date.slice(8, 10)) };
}

/** «Грудень» / «December» for a local date. */
export function monthTitle(date: string, lang: Lang): string {
  return MONTH_TITLE[lang][Number(date.slice(5, 7)) - 1] ?? "";
}

/** Dates from `from` for `n` days. */
export function dateRange(from: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(from, i));
}

/** City for the time-zone plaque; falls back to the zone's last part («Kyiv»). */
export function tzCity(tz: string, lang: Lang): string {
  return TZ_CITY[tz]?.[lang] ?? tz.split("/").pop()?.replace(/_/g, " ") ?? tz;
}

/** True when the device's offset differs from the salon's right now (E6). */
export function deviceTzDiffers(tz: string, now = Date.now()): boolean {
  const salon = utcToLocal(now, tz);
  const d = new Date(now);
  const device = d.getHours() * 60 + d.getMinutes();
  return salon.minute !== device;
}

/** Device local time as {local_time}. */
export function deviceTime(lang: Lang, now = Date.now()): string {
  const d = new Date(now);
  return formatMinute(d.getHours() * 60 + d.getMinutes(), lang);
}
