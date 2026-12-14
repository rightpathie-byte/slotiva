// Pure helpers for starting inside Telegram (no window access: unit-tested in tests/webapp.test.ts).

/**
 * Route from location.hash. Telegram appends its launch params to the hash: «#tgWebAppData=…» when the URL had
 * no hash, «#/my?tgWebAppData=…» (or «&tgWebAppData=…») when it had one. Those are not routes.
 */
export function routeFromHash(hash: string): string {
  const raw = hash.replace(/^#/, "");
  if (!raw.startsWith("/")) return "/";
  const path = raw.split(/[?&]tgWebApp/)[0]!.split("?")[0]!;
  return path || "/";
}

export interface MainButtonState {
  text: string;
  visible: boolean;
  active: boolean;
  progress: boolean;
}

export interface MainButtonParams {
  text?: string;
  is_visible: boolean;
  is_active: boolean;
  color?: string;
  text_color?: string;
}

export interface ButtonColors {
  ctaBg: string;
  ctaText: string;
  /** The native button does not grey out by itself when inactive: these colors show it. */
  idleBg: string;
  idleText: string;
}

/** setParams() payload. Telegram throws on an empty text, so text is sent only when there is one. */
export function mainButtonParams(state: MainButtonState, chrome: ButtonColors | null): MainButtonParams {
  const active = state.active && !state.progress;
  const p: MainButtonParams = { is_visible: state.visible, is_active: active };
  if (state.text.trim()) p.text = state.text;
  if (chrome) {
    const idle = !state.active && !state.progress;
    p.color = idle ? chrome.idleBg : chrome.ctaBg;
    p.text_color = idle ? chrome.idleText : chrome.ctaText;
  }
  return p;
}

/** E8: return to a step only when the client had really started (at least one service chosen). */
export function isRestorable(d: { step: string | null; services: readonly string[] } | null): boolean {
  return !!d && !!d.step && d.services.length > 0;
}

/** The part of Telegram's MainButton that applyMainButton uses. */
export interface BottomButtonLike {
  isProgressVisible: boolean;
  setParams(p: MainButtonParams): unknown;
  showProgress(leaveActive?: boolean): unknown;
  hideProgress(): unknown;
}

/**
 * Applies a state to the native button. Progress first, params last: Telegram's hideProgress() turns the
 * button back on, which would make an inactive «Далі» tappable.
 */
export function applyMainButton(mb: BottomButtonLike, state: MainButtonState, chrome: ButtonColors | null): void {
  if (state.progress) mb.showProgress(false);
  else if (mb.isProgressVisible) mb.hideProgress();
  mb.setParams(mainButtonParams(state, chrome));
}
