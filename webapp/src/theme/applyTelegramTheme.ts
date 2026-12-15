// Applies theme + light/dark mode to <html> and paints Telegram's chrome in the token colors.
// The theme comes from the salon (/api/me → salon.theme); the last one is cached in localStorage so the
// next start paints the right colors before the network answers.
import { THEMES, type ThemeId } from "../../../shared/types";
import { colorScheme, paintTelegramChrome } from "../lib/telegram";
import { loadThemeFonts } from "./fonts";

const CACHE_KEY = "slotiva.theme";
/** The demo style switcher of stages 5–6 kept its choice here; the salon setting replaced it. */
const OLD_OVERRIDE_KEY = "slotiva.themeOverride";

const isTheme = (v: unknown): v is ThemeId => typeof v === "string" && (THEMES as readonly string[]).includes(v);

function read(key: string): ThemeId | null {
  try {
    const v = localStorage.getItem(key);
    return isTheme(v) ? v : null;
  } catch {
    return null;
  }
}

function write(key: string, v: ThemeId | null): void {
  try {
    if (v) localStorage.setItem(key, v);
    else localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

let salonTheme: ThemeId = read(CACHE_KEY) ?? "powder";
const listeners = new Set<() => void>();

write(OLD_OVERRIDE_KEY, null);

/** The theme on screen now. */
export function currentTheme(): ThemeId {
  return salonTheme;
}

/** Reads a resolved CSS custom property as a #rrggbb color (Telegram needs hex). */
function tokenHex(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color; // "rgb(r, g, b)"
  probe.remove();
  const parts = rgb.match(/\d+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
  return `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Sets data-theme/data-mode, loads the fonts and repaints Telegram's header, bottom bar and MainButton. */
export function applyTheme(): void {
  const root = document.documentElement;
  const theme = currentTheme();
  const mode = colorScheme();
  const changed = root.dataset.theme !== theme || root.dataset.mode !== mode;
  root.dataset.theme = theme;
  root.dataset.mode = mode;
  loadThemeFonts(theme);
  paintTelegramChrome({
    bg: tokenHex("--bg"),
    surface: tokenHex("--surface"),
    ctaBg: tokenHex("--cta-bg"),
    ctaText: tokenHex("--cta-text"),
    idleBg: tokenHex("--surface-soft"),
    idleText: tokenHex("--text-muted"),
  });
  if (changed) listeners.forEach((l) => l());
}

/** The salon theme came from /api/me or was picked in the settings: remembers it and cross-fades (≤ 250 ms). */
export function setSalonTheme(theme: ThemeId): void {
  if (theme === salonTheme) return;
  salonTheme = theme;
  write(CACHE_KEY, theme);
  const root = document.documentElement;
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    root.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 250, easing: "ease-out" });
  }
  applyTheme();
}

/** Re-render hook source: fires after the theme or mode changed. */
export function subscribeTheme(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
