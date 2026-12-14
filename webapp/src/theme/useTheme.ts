import { useSyncExternalStore } from "react";
import type { ThemeId } from "../../../shared/types";
import { currentTheme, subscribeTheme } from "./applyTelegramTheme";

/** The theme on screen; re-renders when it changes (demo style switch, salon theme from /me). */
export function useThemeId(): ThemeId {
  return useSyncExternalStore(subscribeTheme, currentTheme);
}
