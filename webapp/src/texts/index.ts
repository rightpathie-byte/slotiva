import { tg } from "../lib/telegram";
import { en } from "./en";
import { uk, type TextKey } from "./uk";

/** docs/02-prd.md: uk → Ukrainian, anything else → English. Outside Telegram — the browser language. */
const code = tg?.initDataUnsafe.user?.language_code ?? navigator.language;
export const lang: "uk" | "en" = code.toLowerCase().startsWith("uk") ? "uk" : "en";

export function t(key: TextKey): string {
  return (lang === "uk" ? uk : en)[key];
}
