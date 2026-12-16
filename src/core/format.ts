// Date, time and hours formats for bot messages (docs/04-flows.md §0 "Формати"). Pure functions.
// Own tables (src/texts/formats.ts) instead of Intl: Intl's uk-UA short month is "груд." (with a dot), the docs want "груд".
import type { Lang } from "../../shared/types";
import { CLOSED, CURRENCY, MONTH_FULL, MONTH_SHORT, WEEKDAY_CAP, WEEKDAY_SHORT } from "../texts/formats";
import { utcToLocal } from "./time";

/** The salon's address in the reader's language; without an English one the Ukrainian is shown (decision 56). */
export function localAddress(salon: { address: string | null; addressEn: string | null }, lang: Lang): string | null {
  return (lang === "en" && salon.addressEn) || salon.address;
}

/** `{date}`: «пт, 19 груд» / «Fri, Dec 19». */
export function formatDateShort(ms: number, tz: string, lang: Lang): string {
  return dateWith(MONTH_SHORT, ms, tz, lang);
}

/** `{date_full}` of the message cards: «пт, 19 грудня» / «Fri, December 19». */
export function formatDateFull(ms: number, tz: string, lang: Lang): string {
  return dateWith(MONTH_FULL, ms, tz, lang);
}

function dateWith(months: Record<Lang, readonly string[]>, ms: number, tz: string, lang: Lang): string {
  const l = utcToLocal(ms, tz);
  const day = Number(l.date.slice(8, 10));
  const wd = WEEKDAY_SHORT[lang][l.weekday];
  const mon = months[lang][Number(l.date.slice(5, 7)) - 1];
  return lang === "uk" ? `${wd}, ${day} ${mon}` : `${wd}, ${mon} ${day}`;
}

/** Minutes from midnight → «14:30» / «2:30 PM». `compact` (en only): «9 AM» for whole hours (hours summary). */
export function formatMinute(minute: number, lang: Lang, compact = false): string {
  const m = minute % 60;
  if (lang === "uk") return `${Math.floor(minute / 60)}:${String(m).padStart(2, "0")}`; // 1440 → «24:00»
  const h = Math.floor(minute / 60) % 24;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h < 12 ? "AM" : "PM";
  return compact && m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** `{time}` of a moment: «14:30» / «2:30 PM». */
export function formatTime(ms: number, tz: string, lang: Lang): string {
  return formatMinute(utcToLocal(ms, tz).minute, lang);
}

/** `{time_range}`: «14:30–16:00» / «2:30–4:00 PM» (one AM/PM when both ends share it). */
export function formatTimeRange(startMs: number, endMs: number, tz: string, lang: Lang): string {
  const a = formatTime(startMs, tz, lang);
  const b = formatTime(endMs, tz, lang);
  if (lang === "en" && a.slice(-2) === b.slice(-2)) return `${a.slice(0, -3)}–${b}`;
  return `${a}–${b}`;
}

const NBSP = "\u00a0";

/** «4 210» / «4,210». */
export function formatCount(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "uk" ? "uk-UA" : "en-US").format(n).replace(/\s/g, NBSP);
}

/** `{services_short}`: the first service and how many more: «Манікюр +1». */
export function servicesShort(items: readonly { nameUk: string; nameEn: string }[], lang: Lang): string {
  const first = items[0];
  if (!first) return "";
  const name = lang === "en" ? first.nameEn : first.nameUk;
  return items.length > 1 ? `${name} +${items.length - 1}` : name;
}

/** `{price}`: «450 грн» · «1 100 грн» / «450 UAH» · «1,100 UAH». Kopiyky only when not whole. */
export function formatPrice(minor: number, lang: Lang): string {
  const whole = minor % 100 === 0;
  const n = new Intl.NumberFormat(lang === "uk" ? "uk-UA" : "en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })
    .format(minor / 100)
    .replace(/\s/g, NBSP);
  return `${n}${NBSP}${CURRENCY[lang]}`;
}

export interface DayRange {
  weekday: number;
  startMin: number;
  endMin: number;
}

/**
 * `{hours_summary}`: salon hours per weekday (earliest start – latest end over all masters), equal neighbouring days
 * grouped: «Пн–Пт 9:00–20:00, Сб 10:00–18:00, Нд — вихідний» / «Mon–Fri 9 AM–8 PM, Sat 10 AM–6 PM, Sun closed».
 */
export function hoursSummary(ranges: readonly DayRange[], lang: Lang): string {
  const days: (string | null)[] = [];
  for (let wd = 0; wd < 7; wd++) {
    const day = ranges.filter((r) => r.weekday === wd);
    if (day.length === 0) {
      days.push(null);
      continue;
    }
    const start = Math.min(...day.map((r) => r.startMin));
    const end = Math.max(...day.map((r) => r.endMin));
    days.push(`${formatMinute(start, lang, true)}–${formatMinute(end, lang, true)}`);
  }
  const parts: string[] = [];
  let i = 0;
  while (i < 7) {
    let j = i;
    while (j + 1 < 7 && days[j + 1] === days[i]) j++;
    const names = WEEKDAY_CAP[lang];
    const label = i === j ? names[i] : `${names[i]}–${names[j]}`;
    const value = days[i];
    if (value === null) parts.push(`${label}${CLOSED[lang]}`);
    else parts.push(`${label} ${value}`);
    i = j + 1;
  }
  return parts.join(", ");
}
