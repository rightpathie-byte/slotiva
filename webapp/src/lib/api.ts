// Calls to the Worker's /api with `Authorization: tma <initData>` (06-architecture §7.1).
// Errors come back as { error: { code } }; the screens turn the code into text (04-flows).
import type { ApiErrorBody } from "../../../shared/types";
import { tg } from "./telegram";

export interface ApiReply<T = unknown> {
  status: number;
  ok: boolean;
  body: T | ApiErrorBody | null;
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<ApiReply<T>> {
  const headers: Record<string, string> = { Authorization: `tma ${tg?.initData ?? ""}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, ok: res.ok, body: parsed as T | ApiErrorBody | null };
}
