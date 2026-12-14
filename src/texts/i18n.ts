import { en } from "./en";
import { uk, type TextKey } from "./uk";

export type Lang = "uk" | "en";
export type { TextKey };

const dict: Record<Lang, Record<TextKey, string>> = { uk, en };

/** docs/02-prd.md: language from Telegram settings — uk → Ukrainian, anything else → English. */
export function langFromTelegram(languageCode: string | undefined): Lang {
  return languageCode?.toLowerCase().startsWith("uk") ? "uk" : "en";
}

/** Escapes a value for Telegram HTML parse mode. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Text by key with {vars}. Values are HTML-escaped (texts themselves may contain HTML tags). */
export function t(lang: Lang, key: TextKey, vars: Record<string, string | number> = {}): string {
  return dict[lang][key].replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = vars[name];
    return v === undefined ? m : escapeHtml(String(v));
  });
}

/** Bot command list for setMyCommands (docs/04-flows.md §1). `/admin` only in demo mode. */
export function botCommands(lang: Lang, mode: "demo" | "production"): { command: string; description: string }[] {
  const base = ["start", "book", "my", "lang", "help"] as const;
  const names: readonly (typeof base[number] | "admin")[] = mode === "demo" ? [...base, "admin"] : base;
  return names.map((c) => ({ command: c, description: t(lang, `cmd.${c}`) }));
}
