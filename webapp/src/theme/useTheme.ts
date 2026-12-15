import { useSyncExternalStore } from "react";
import type { ThemeId } from "../../../shared/types";
import { colorScheme, type ColorScheme } from "../lib/telegram";
import { currentTheme, subscribeTheme } from "./applyTelegramTheme";

/** The theme on screen; re-renders when it changes (settings, salon theme from /me). */
export function useThemeId(): ThemeId {
  return useSyncExternalStore(subscribeTheme, currentTheme);
}

export function useThemeMode(): ColorScheme {
  return useSyncExternalStore(subscribeTheme, colorScheme);
}
