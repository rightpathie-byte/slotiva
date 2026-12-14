import type { Lang } from "../../../shared/types";

/** Plural category for uk (one / few / many); en uses one / many. */
export function pluralForm(lang: Lang, n: number): "one" | "few" | "many" {
  if (lang === "en") return n === 1 ? "one" : "many";
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "one";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
  return "many";
}
