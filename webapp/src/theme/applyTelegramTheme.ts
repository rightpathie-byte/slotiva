// Applies theme + light/dark mode to <html> and paints Telegram's chrome in the token colors.
import { colorScheme, paintTelegramChrome } from "../lib/telegram";

export type ThemeId = "powder";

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

export function applyTheme(theme: ThemeId = "powder"): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = colorScheme();
  paintTelegramChrome({
    bg: tokenHex("--bg"),
    surface: tokenHex("--surface"),
    ctaBg: tokenHex("--cta-bg"),
    ctaText: tokenHex("--cta-text"),
  });
}
