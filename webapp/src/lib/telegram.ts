// Thin wrapper over window.Telegram.WebApp (telegram-web-app.js). Only what the app uses is typed.
// Outside Telegram (a plain browser) `tg` is null and every helper is a safe no-op.

export type ColorScheme = "light" | "dark";

import { applyMainButton, type ButtonColors, type MainButtonState } from "./launch";

interface TgMainButton {
  text: string;
  isVisible: boolean;
  isActive: boolean;
  isProgressVisible: boolean;
  setParams(params: { color?: string; text_color?: string; text?: string; is_visible?: boolean; is_active?: boolean; has_shine_effect?: boolean }): TgMainButton;
  onClick(cb: () => void): TgMainButton;
  offClick(cb: () => void): TgMainButton;
  showProgress(leaveActive?: boolean): TgMainButton;
  hideProgress(): TgMainButton;
}

interface TgBackButton {
  show(): void;
  hide(): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
}

interface TgHaptic {
  impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
  notificationOccurred(type: "error" | "success" | "warning"): void;
  selectionChanged(): void;
}

interface TgCloudStorage {
  setItem(key: string, value: string, cb?: (err: string | null, ok?: boolean) => void): void;
  getItem(key: string, cb: (err: string | null, value?: string) => void): void;
  removeItem(key: string, cb?: (err: string | null, ok?: boolean) => void): void;
}

type TgEvent = "themeChanged" | "activated" | "deactivated";

interface WebApp {
  initData: string;
  version: string;
  platform: string;
  colorScheme: ColorScheme;
  initDataUnsafe: { user?: { language_code?: string; first_name?: string }; start_param?: string };
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor?(color: string): void;
  onEvent(event: TgEvent, handler: () => void): void;
  offEvent(event: TgEvent, handler: () => void): void;
  openLink(url: string): void;
  openTelegramLink?(url: string): void;
  /** Bot API 6.9+: asks the user to share their phone; Telegram sends the contact to the bot. */
  requestContact?(callback: (shared: boolean) => void): void;
  disableVerticalSwipes?(): void;
  MainButton: TgMainButton;
  BackButton: TgBackButton;
  HapticFeedback?: TgHaptic;
  CloudStorage?: TgCloudStorage;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

/** The Telegram WebApp object, or null when opened outside Telegram (or initData is empty). */
export const tg: WebApp | null = window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;

const atLeast = (v: string) => !!tg && tg.isVersionAtLeast(v);

/** Light/dark from Telegram; in a plain browser — from the system setting. */
export function colorScheme(): ColorScheme {
  if (tg) return tg.colorScheme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Value of `?startapp=` (deep link), if any. */
export function startParam(): string | null {
  return tg?.initDataUnsafe.start_param ?? null;
}

export interface ChromeColors extends ButtonColors {
  bg: string;
  surface: string;
}

let chrome: ChromeColors | null = null;

/** Paints Telegram's own header, background, bottom bar and MainButton (docs/05-design.md §2.6). */
export function paintTelegramChrome(colors: ChromeColors): void {
  chrome = colors;
  if (!tg) return;
  // Runs before React (no error boundary yet): a client refusing a call must not leave a black screen.
  // Hex colors in setHeaderColor need Bot API 6.9+, the bottom bar 7.10+.
  safe(() => {
    if (atLeast("6.9")) {
      tg.setHeaderColor(colors.bg);
      tg.setBackgroundColor(colors.bg);
    }
  });
  safe(() => atLeast("7.10") && tg.setBottomBarColor?.(colors.surface));
  safe(() => tg.MainButton.setParams({ color: colors.ctaBg, text_color: colors.ctaText }));
}

/** Calls into Telegram's client that may throw on old or unusual clients. */
function safe(fn: () => unknown): void {
  try {
    fn();
  } catch {
    /* keep the app running */
  }
}

/** ready() + expand() at start; `onTheme` runs now and on every Telegram theme change. */
export function initTelegram(onTheme: () => void): void {
  safe(onTheme);
  if (!tg) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", onTheme);
    return;
  }
  safe(() => tg.onEvent("themeChanged", onTheme));
  safe(() => tg.ready());
  safe(() => tg.expand());
  // Scrolling lists must not drag the whole Mini App down (Bot API 7.7+).
  safe(() => atLeast("7.7") && tg.disableVerticalSwipes?.());
}

// ---------- MainButton ----------

export type { MainButtonState };

/** Sets the native MainButton (text only when non-empty: Telegram throws on ""). */
export function setMainButton(state: MainButtonState): void {
  if (!tg) return;
  try {
    applyMainButton(tg.MainButton, state, chrome);
  } catch {
    /* an old client refusing a param must not take the screen down */
  }
}

export function onMainButton(cb: () => void): () => void {
  if (!tg) return () => {};
  safe(() => tg.MainButton.onClick(cb));
  return () => safe(() => tg.MainButton.offClick(cb));
}

// ---------- BackButton ----------

export function showBackButton(cb: () => void): () => void {
  if (!tg) return () => {};
  safe(() => {
    tg.BackButton.onClick(cb);
    tg.BackButton.show();
  });
  return () =>
    safe(() => {
      tg.BackButton.offClick(cb);
      tg.BackButton.hide();
    });
}

// ---------- Haptics (§9) ----------

export const haptic = {
  light: () => safe(() => tg?.HapticFeedback?.impactOccurred("light")),
  medium: () => safe(() => tg?.HapticFeedback?.impactOccurred("medium")),
  select: () => safe(() => tg?.HapticFeedback?.selectionChanged()),
  success: () => safe(() => tg?.HapticFeedback?.notificationOccurred("success")),
  warning: () => safe(() => tg?.HapticFeedback?.notificationOccurred("warning")),
  error: () => safe(() => tg?.HapticFeedback?.notificationOccurred("error")),
};

// ---------- Storage: localStorage + Telegram CloudStorage (survives reinstall/other device) ----------

export function cloudGet(key: string): Promise<string | null> {
  const cs = atLeast("6.9") ? tg?.CloudStorage : undefined;
  if (!cs) return Promise.resolve(null);
  return new Promise((resolve) => {
    // A client that never answers must not hold the app's start: give up after 1.5 s.
    const timer = setTimeout(() => resolve(null), 1500);
    try {
      cs.getItem(key, (err, value) => {
        clearTimeout(timer);
        resolve(err ? null : value || null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export function cloudSet(key: string, value: string | null): void {
  const cs = atLeast("6.9") ? tg?.CloudStorage : undefined;
  if (!cs) return;
  try {
    if (value === null) cs.removeItem(key);
    else cs.setItem(key, value);
  } catch {
    /* CloudStorage is best effort */
  }
}

// ---------- Misc ----------

export function openLink(url: string): void {
  if (tg) safe(() => tg.openLink(url));
  else window.open(url, "_blank", "noopener");
}

/** A t.me link: opens the chat inside Telegram without closing the Mini App. */
export function openTelegramLink(url: string): void {
  if (tg?.openTelegramLink) safe(() => tg.openTelegramLink?.(url));
  else window.open(url, "_blank", "noopener");
}

/** Asks Telegram for the user's phone. Resolves true if the user agreed. */
export function requestContact(): Promise<boolean> {
  if (!tg?.requestContact || !atLeast("6.9")) return Promise.resolve(false);
  return new Promise((resolve) => tg.requestContact!((shared) => resolve(shared)));
}

export function closeApp(): void {
  tg?.close();
}
