// «Onboarding seen» flag (C-01): localStorage for an instant answer, CloudStorage so a cleared WebView or another
// device does not show it again.
import { useSyncExternalStore } from "react";
import { cloudGet, cloudSet } from "./telegram";

const KEY = "slotiva.onb";
const CLOUD_KEY = "slotiva_onb";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let seen = read();

export function finishOnboarding(): void {
  seen = true;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* private mode */
  }
  cloudSet(CLOUD_KEY, "1");
  listeners.forEach((l) => l());
}

/** Local flag missing: ask the cloud once (a returning user on a fresh WebView). */
if (!seen) {
  void cloudGet(CLOUD_KEY).then((v) => {
    if (v === "1" && !seen) finishOnboarding();
  });
}

export function useOnboarded(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => seen,
  );
}
