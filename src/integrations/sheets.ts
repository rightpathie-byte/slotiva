// Google Sheets API with a service account (06-architecture §11): a JWT signed with RS256 by WebCrypto is exchanged
// for an access token, which is cached for 50 minutes (Cache API + this isolate's memory).
// Our rows live on their own tab and are found by the booking id in column A; nothing else in the file is touched.
import { SHEET_COLUMNS, type SheetCell } from "../core/sheetRow";
import type { Env } from "../env";

export type SheetsEnv = Pick<Env, "GOOGLE_SA_EMAIL" | "GOOGLE_SA_KEY">;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TOKEN_TTL_S = 50 * 60;
const TIMEOUT_MS = 10_000;
export const SHEET_TAB = "Slotiva";
/** Column widths in px: date, time, client and the start of the services fit a phone screen. */
const WIDTHS: Record<(typeof SHEET_COLUMNS)[number], number> = {
  id: 280,
  date: 90,
  time: 50,
  client: 115,
  services: 220,
  master: 130,
  status: 130,
  total: 85,
  paid: 110,
  phone: 130,
  source: 90,
  created: 125,
};
/** Google's phone view hides the top 57 px of any sheet under its own bar: the header is tall, its text at the bottom. */
const HEADER_PX = 60;
const LAST_COLUMN = String.fromCharCode(64 + SHEET_COLUMNS.length); // "L"

/** The message has only the step and Google's status word: never the key, the token or row contents. */
export class SheetsError extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
    reason = "",
  ) {
    super(`sheets ${step}: ${status}${reason ? ` ${reason}` : ""}`);
    this.name = "SheetsError";
  }
  /** Not shared with us, does not exist, or is not a Google spreadsheet (an uploaded .xlsx). */
  get noAccess(): boolean {
    return this.step !== "token" && (this.status === 403 || this.status === 404 || this.status === 400);
  }
}

// ── Service account key ─────────────────────────────────────────────────────

interface Account {
  email: string;
  pem: string;
}

/** GOOGLE_SA_KEY may be the whole JSON file from Google or only its private_key; null = not configured. */
export function serviceAccount(env: SheetsEnv): Account | null {
  const raw = (env.GOOGLE_SA_KEY ?? "").replace(/^﻿/, "").trim();
  if (!raw) return null;
  let email = (env.GOOGLE_SA_EMAIL ?? "").trim();
  let pem = raw;
  if (raw.startsWith("{")) {
    try {
      const json = JSON.parse(raw) as { client_email?: unknown; private_key?: unknown };
      pem = typeof json.private_key === "string" ? json.private_key : "";
      if (!email && typeof json.client_email === "string") email = json.client_email;
    } catch {
      return null;
    }
  }
  return email && pem ? { email, pem } : null;
}

const b64url = (data: string | ArrayBuffer): string => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** The signed JWT that Google exchanges for an access token. */
export async function signJwt(account: Account, nowMs: number): Promise<string> {
  const body = account.pem
    .replace(/\\n/g, "\n")
    .replace(/-----[^-]+-----/g, "")
    .replace(/[^A-Za-z0-9+/=]/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const iat = Math.floor(nowMs / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: account.email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }));
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(signature)}`;
}

// ── Access token ────────────────────────────────────────────────────────────

let memory: { email: string; token: string; until: number } | null = null;

/** Tests start from an empty cache. */
export function forgetToken(): void {
  memory = null;
}

/** Cloudflare's cache; absent in tests. */
const edgeCache = (): Cache | null => (typeof caches === "undefined" ? null : ((caches as unknown as { default?: Cache }).default ?? null));
const cacheKey = (email: string) => `https://token.slotiva.internal/google/${encodeURIComponent(email)}`;

async function accessToken(env: SheetsEnv, nowMs: number): Promise<string> {
  const account = serviceAccount(env);
  if (!account) throw new SheetsError("token", 0, "not configured");
  if (memory && memory.email === account.email && memory.until > nowMs) return memory.token;
  const cache = edgeCache();
  const hit = await cache?.match(cacheKey(account.email));
  if (hit) return hit.text();

  let assertion: string;
  try {
    assertion = await signJwt(account, nowMs);
  } catch {
    throw new SheetsError("token", 0, "bad key"); // the original error could quote the key
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !data.access_token) throw new SheetsError("token", res.status, typeof data.error === "string" ? data.error : "");
  memory = { email: account.email, token: data.access_token, until: nowMs + TOKEN_TTL_S * 1000 };
  await cache?.put(cacheKey(account.email), new Response(data.access_token, { headers: { "Cache-Control": `max-age=${TOKEN_TTL_S}` } }));
  return data.access_token;
}

// ── Spreadsheet calls ───────────────────────────────────────────────────────

async function call<T>(env: SheetsEnv, nowMs: number, step: string, method: string, path: string, body?: unknown): Promise<T> {
  const token = await accessToken(env, nowMs);
  const res = await fetch(`${API}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { status?: string } };
  if (!res.ok) {
    if (res.status === 401) {
      forgetToken();
      const email = serviceAccount(env)?.email;
      if (email) await edgeCache()?.delete(cacheKey(email));
    }
    throw new SheetsError(step, res.status, data.error?.status ?? "");
  }
  return data as T;
}

const range = (a1: string) => encodeURIComponent(`${SHEET_TAB}!${a1}`);

/** Only for a tab we have just made: later the owner's own widths and hidden columns stay. The technical id is hidden. */
function layout(sheetId: number): unknown[] {
  const column = (i: number) => ({ sheetId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 });
  return [
    ...SHEET_COLUMNS.map((c, i) => ({ updateDimensionProperties: { range: column(i), properties: { pixelSize: WIDTHS[c] }, fields: "pixelSize" } })),
    { updateDimensionProperties: { range: column(0), properties: { hiddenByUser: true }, fields: "hiddenByUser" } },
    { repeatCell: { range: { sheetId }, cell: { userEnteredFormat: { wrapStrategy: "WRAP", verticalAlignment: "TOP" } }, fields: "userEnteredFormat(wrapStrategy,verticalAlignment)" } },
    { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, verticalAlignment: "BOTTOM" } }, fields: "userEnteredFormat(textFormat.bold,verticalAlignment)" } },
    { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: HEADER_PX }, fields: "pixelSize" } },
  ];
}

/** Finds or creates our tab and writes the header row. Writing also proves the Editor access (not only reading). */
export async function prepareSheet(env: SheetsEnv, nowMs: number, id: string, header: readonly string[]): Promise<void> {
  const file = await call<{ sheets?: { properties?: { title?: string } }[] }>(env, nowMs, "open", "GET", `${id}?fields=sheets.properties.title`);
  if (!file.sheets?.some((s) => s.properties?.title === SHEET_TAB)) {
    const made = await call<{ replies?: { addSheet?: { properties?: { sheetId?: number } } }[] }>(env, nowMs, "tab", "POST", `${id}:batchUpdate`, {
      requests: [{ addSheet: { properties: { title: SHEET_TAB, gridProperties: { rowCount: 1000, columnCount: SHEET_COLUMNS.length, frozenRowCount: 1 } } } }],
    });
    const sheetId = made.replies?.[0]?.addSheet?.properties?.sheetId;
    if (sheetId !== undefined) await call(env, nowMs, "layout", "POST", `${id}:batchUpdate`, { requests: layout(sheetId) });
  }
  await call(env, nowMs, "header", "PUT", `${id}/values/${range(`A1:${LAST_COLUMN}1`)}?valueInputOption=RAW`, { values: [header] });
}

/**
 * Writes the rows: a known booking id (column A) → its row is updated, a new one → appended. At most four
 * requests, whatever the number of rows; repeating the call changes nothing. RAW and stringValue: a client named
 * "=1+1" stays text. New rows go through appendCells, which always starts at column A: values.append skipped the
 * hidden id column and shifted the row.
 */
export async function upsertRows(env: SheetsEnv, nowMs: number, id: string, header: readonly string[], rows: readonly (readonly SheetCell[])[]): Promise<void> {
  let ids: string[][];
  try {
    ids = (await call<{ values?: string[][] }>(env, nowMs, "read", "GET", `${id}/values/${range("A:A")}`)).values ?? [];
    if (ids.length === 0) await prepareSheet(env, nowMs, id, header);
  } catch (e) {
    if (!(e instanceof SheetsError && e.step === "read" && e.status === 400)) throw e;
    await prepareSheet(env, nowMs, id, header); // the tab was deleted or renamed: start it again
    ids = [];
  }
  const rowOf = new Map(ids.map((r, i) => [r[0], i + 1]));
  const known = rows.filter((r) => rowOf.has(String(r[0])));
  const fresh = rows.filter((r) => !rowOf.has(String(r[0])));
  if (known.length > 0) {
    await call(env, nowMs, "update", "POST", `${id}/values:batchUpdate`, {
      valueInputOption: "RAW",
      data: known.map((r) => {
        const n = rowOf.get(String(r[0])) as number;
        return { range: `${SHEET_TAB}!A${n}:${LAST_COLUMN}${n}`, values: [r] };
      }),
    });
  }
  if (fresh.length > 0) {
    const file = await call<{ sheets?: { properties?: { sheetId?: number; title?: string } }[] }>(env, nowMs, "open", "GET", `${id}?fields=sheets.properties(sheetId,title)`);
    const sheetId = file.sheets?.find((s) => s.properties?.title === SHEET_TAB)?.properties?.sheetId;
    if (sheetId === undefined) throw new SheetsError("append", 404, "no tab"); // removed a moment ago: the retry makes it again
    const cell = (v: SheetCell) => ({ userEnteredValue: typeof v === "number" ? { numberValue: v } : { stringValue: v } });
    await call(env, nowMs, "append", "POST", `${id}:batchUpdate`, {
      requests: [{ appendCells: { sheetId, rows: fresh.map((r) => ({ values: r.map(cell) })), fields: "userEnteredValue" } }],
    });
  }
}
