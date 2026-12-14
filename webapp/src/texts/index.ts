// Mini App language: the user's choice (users.lang from /api/me) wins over Telegram's language (decision #48).
// Switching (Profile → Language) re-renders without a restart (C-12): components read texts via useT().
import { useSyncExternalStore } from "react";
import type { Lang } from "../../../shared/types";
import { tg } from "../lib/telegram";
import { en } from "./en";
import { pluralForm } from "./plural";
import { uk, type TextKey } from "./uk";

export type { TextKey };

const dict: Record<Lang, Record<TextKey, string>> = { uk, en };

/** uk → Ukrainian, anything else → English. Outside Telegram — the browser language. */
const code = tg?.initDataUnsafe.user?.language_code ?? navigator.language;
let current: Lang = code.toLowerCase().startsWith("uk") ? "uk" : "en";
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  document.documentElement.lang = lang;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export type Vars = Record<string, string | number>;

/** Text by key with {vars} in the given language. */
export function text(lang: Lang, key: TextKey, vars: Vars = {}): string {
  return dict[lang][key].replace(/\{(\w+)\}/g, (m, name: string) => (vars[name] === undefined ? m : String(vars[name])));
}

type PluralBase<K> = K extends `${infer B}.one` ? B : never;
export type PluralKey = PluralBase<TextKey>;

export function plural(lang: Lang, base: PluralKey, n: number, vars: Vars = {}): string {
  return text(lang, `${base}.${pluralForm(lang, n)}` as TextKey, { n, ...vars });
}

export interface T {
  (key: TextKey, vars?: Vars): string;
  lang: Lang;
  plural(base: PluralKey, n: number, vars?: Vars): string;
}

function makeT(lang: Lang): T {
  const fn = ((key: TextKey, vars?: Vars) => text(lang, key, vars)) as T;
  fn.lang = lang;
  fn.plural = (base, n, vars) => plural(lang, base, n, vars);
  return fn;
}

const cache: Record<Lang, T> = { uk: makeT("uk"), en: makeT("en") };

/** Texts of the current language; the component re-renders when the language changes. */
export function useT(): T {
  const lang = useSyncExternalStore(subscribe, getLang);
  return cache[lang];
}

/** For non-React code (toasts from mutations etc.). */
export function t(key: TextKey, vars?: Vars): string {
  return text(current, key, vars);
}
