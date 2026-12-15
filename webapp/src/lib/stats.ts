// Pure helpers of the statistics screen (A-09): periods, their titles, comparison with the period before.
import type { Lang } from "../../../shared/types";
import { addDays, diffDays } from "../../../src/core/time";
import { dateShortOf, monthTitle } from "./format";
import { weekStart } from "./schedule";

export type PeriodKind = "week" | "month" | "custom";
export interface Period {
  from: string;
  to: string;
}

/** Same limit as the server's (src/core/stats.ts). */
export const MAX_PERIOD_DAYS = 62;

/** First day of the month `n` months away. */
export function monthStart(date: string, n = 0): string {
  const m = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
}

/** The week (Mon–Sun) or the calendar month that `date` falls in. */
export function periodOf(kind: "week" | "month", date: string): Period {
  if (kind === "month") return { from: monthStart(date), to: addDays(monthStart(date, 1), -1) };
  const from = weekStart(date);
  return { from, to: addDays(from, 6) };
}

export function shiftPeriod(kind: "week" | "month", from: string, dir: -1 | 1): string {
  return kind === "month" ? monthStart(from, dir) : addDays(from, 7 * dir);
}

export function badPeriod(p: Period): boolean {
  if (!p.from || !p.to) return true;
  const n = diffDays(p.from, p.to);
  return !(n >= 0 && n < MAX_PERIOD_DAYS);
}

/** «пн, 14 груд – нд, 20 груд», «Грудень 2026». */
export function periodTitle(kind: PeriodKind, p: Period, lang: Lang): string {
  return kind === "month" ? `${monthTitle(p.from, lang)} ${p.from.slice(0, 4)}` : `${dateShortOf(p.from, lang)} – ${dateShortOf(p.to, lang)}`;
}

/** "+12%", "−8%", "0%"; null = nothing to compare with. */
export function delta(now: number | null, before: number | null): string | null {
  if (now === null || before === null || before <= 0) return null;
  const d = Math.round(((now - before) / before) * 100);
  return d === 0 ? "0%" : `${d > 0 ? "+" : "−"}${Math.abs(d)}%`;
}

/** Which days get a caption under the chart: all of a week, every 7th of a longer period. */
export function captionedDay(index: number, total: number): boolean {
  return total <= 7 || index % 7 === 0;
}

/** "50.4501, 30.5234" as copied from a map; "" = no point; undefined = not coordinates. */
export function parseGeo(raw: string): { lat: number; lng: number } | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  const m = /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(v);
  if (!m) return undefined;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}
