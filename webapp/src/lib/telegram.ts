// Thin wrapper over window.Telegram.WebApp (telegram-web-app.js). Only what the app uses is typed.
// Outside Telegram (a plain browser) `tg` is null and every helper is a no-op.

export type ColorScheme = "light" | "dark";

interface MainButton {
  setParams(params: { color?: string; text_color?: string; text?: string; is_visible?: boolean }): MainButton;
}

interface WebApp {
  initData: string;
  version: string;
  colorScheme: ColorScheme;
  initDataUnsafe: { user?: { language_code?: string }; start_param?: string };
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor?(color: string): void;
  onEvent(event: "themeChanged", handler: () => void): void;
  openLink(url: string): void;
  /** Bot API 6.9+: asks the user to share their phone; Telegram sends the contact to the bot. */
  requestContact?(callback: (shared: boolean) => void): void;
  MainButton: MainButton;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

/** The Telegram WebApp object, or null when opened outside Telegram (or initData is empty). */
export const tg: WebApp | null = window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;

/** Light/dark from Telegram; in a plain browser — from the system setting. */
export function colorScheme(): ColorScheme {
  if (tg) return tg.colorScheme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export interface ChromeColors {
  bg: string;
  surface: string;
  ctaBg: string;
  ctaText: string;
}

/** Paints Telegram's own header, background, bottom bar and MainButton (docs/05-design.md §2.6). */
export function paintTelegramChrome(colors: ChromeColors): void {
  if (!tg) return;
  // Hex colors in setHeaderColor need Bot API 6.9+, the bottom bar 7.10+.
  if (tg.isVersionAtLeast("6.9")) {
    tg.setHeaderColor(colors.bg);
    tg.setBackgroundColor(colors.bg);
  }
  if (tg.isVersionAtLeast("7.10")) tg.setBottomBarColor?.(colors.surface);
  tg.MainButton.setParams({ color: colors.ctaBg, text_color: colors.ctaText });
}

/** ready() + expand() at start; `onTheme` runs now and on every Telegram theme change. */
export function initTelegram(onTheme: () => void): void {
  onTheme();
  if (!tg) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", onTheme);
    return;
  }
  tg.onEvent("themeChanged", onTheme);
  tg.ready();
  tg.expand();
}
