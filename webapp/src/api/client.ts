// fetch wrapper for the Worker's /api: `Authorization: tma <initData>` (06-architecture §7.1).
// Errors come back as { error: { code } } and are thrown as ApiError; screens turn the code into text (04-flows).
// A failed connection is ApiError with code "NETWORK" (E17).
import type { ApiErrorBody, ErrorCode } from "../../../shared/types";
import { tg } from "../lib/telegram";

export type ClientErrorCode = ErrorCode | "NETWORK";

export class ApiError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    readonly status: number,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** Hook for the app shell: called on 401 INIT_DATA_EXPIRED (E16). */
let onSessionExpired: () => void = () => {};
export function setSessionExpiredHandler(fn: () => void): void {
  onSessionExpired = fn;
}

/** E17: a request with no answer this long counts as «no connection». */
export const REQUEST_TIMEOUT_MS = 15_000;

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `tma ${tg?.initData ?? ""}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  // Telegram's WebView may hold a request in airplane mode and send it when the network is back — after the
  // screen has already been told the action failed. Offline → fail at once; a request that hangs → give up.
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new ApiError("NETWORK", 0);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal });
  } catch {
    throw new ApiError("NETWORK", 0);
  } finally {
    clearTimeout(timer);
  }
  const raw = await res.text();
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const err = (parsed as ApiErrorBody | null)?.error;
    const code: ClientErrorCode = err?.code ?? "INTERNAL";
    if (code === "INIT_DATA_EXPIRED") onSessionExpired();
    throw new ApiError(code, res.status, err?.details ?? {});
  }
  return parsed as T;
}

export const get = <T>(path: string) => request<T>("GET", path);
export const post = <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {});
export const del = <T>(path: string) => request<T>("DELETE", path);
export const patch = <T>(path: string, body: unknown) => request<T>("PATCH", path, body);
