// Navigation helpers: remembers whether the last move was forward or back, so screens slide the right way (§9).
import { navigate as go } from "wouter/use-hash-location";

type Dir = "forward" | "back" | "none";
let last: Dir = "none";

export function navDirection(): Dir {
  return last;
}

export function forward(path: string, opts?: { replace?: boolean }): void {
  last = "forward";
  go(path, opts);
}

export function back(path: string): void {
  last = "back";
  go(path, { replace: true });
}

export function jump(path: string, opts?: { replace?: boolean }): void {
  last = "none";
  go(path, opts);
}
