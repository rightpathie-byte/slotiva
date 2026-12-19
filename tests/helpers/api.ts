// Calling the real Worker app (src/index.ts) in tests: signed initData, a test D1, fake rate limits, fixed clock.
import { clock } from "../../src/api/context";
import { hmacSha256, toHex } from "../../src/core/crypto";
import { materializeCatalog } from "../../src/db/repos/catalog";
import { addMembership, createTenant } from "../../src/db/repos/tenants";
import type { Tenant } from "../../src/db/schema";
import type { Env } from "../../src/env";
import { app } from "../../src/index";
import { presetCatalog } from "../../src/presets";
import { createTestDb, type TestDb } from "./d1";

export const BOT_TOKEN = "1000:test-token";
export const LINK_SECRET = "test-link-secret";
/** Monday 2026-12-14, 08:00 in Kyiv (UTC+2 in winter). */
export const NOW = Date.UTC(2026, 11, 14, 6);
export const MIN = 60_000;
export const H = 60 * MIN;
/** UTC ms of a Kyiv wall time in December (UTC+2). */
export const kyiv = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+02:00`);

export interface TgUser {
  id: number;
  first_name: string;
  language_code?: string;
}

/** initData exactly as Telegram signs it (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
export async function signInitData(user: TgUser | null, authDateSec: number, botToken = BOT_TOKEN, startParam?: string): Promise<string> {
  const params = new URLSearchParams();
  params.set("auth_date", String(authDateSec));
  params.set("query_id", "AAE-test");
  if (user) params.set("user", JSON.stringify(user));
  if (startParam) params.set("start_param", startParam);
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = await hmacSha256("WebAppData", botToken);
  params.set("hash", toHex(await hmacSha256(secret, check)));
  return params.toString();
}

/** Counts per key like the Workers Rate Limiting binding (without the per-location fuzziness). */
export class FakeRateLimit {
  readonly counts = new Map<string, number>();
  constructor(private readonly max: number) {}
  async limit({ key }: { key: string }): Promise<{ success: boolean }> {
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, n);
    return { success: n <= this.max };
  }
}

export interface D1Hooks {
  /** Runs before a batch whose first statement inserts a booking — e.g. to make two requests meet there (OV-01). */
  beforeBookingInsert?: () => Promise<void> | void;
}

/** The test D1 with hooks around the booking insert batch. */
function hookedD1(t: TestDb, hooks: D1Hooks): D1Database {
  const raw = t.d1 as unknown as { prepare: (s: string) => unknown; batch: (s: unknown[]) => Promise<unknown> };
  return {
    prepare: (sql: string) => raw.prepare(sql),
    batch: async (stmts: { sql?: string }[]) => {
      if (hooks.beforeBookingInsert && /^\s*insert into bookings/i.test(stmts[0]?.sql ?? "")) await hooks.beforeBookingInsert();
      return raw.batch(stmts);
    },
  } as unknown as D1Database;
}

export interface TestApi {
  t: TestDb;
  env: Env;
  hooks: D1Hooks;
  limits: { write: FakeRateLimit; read: FakeRateLimit; admin: FakeRateLimit };
  /** Calls the app as this Telegram user. */
  as(user: TgUser, opts?: { authDateSec?: number; startParam?: string }): Caller;
}

export interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

export type Caller = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply>;

export function createTestApi(over: Partial<Env> = {}): TestApi {
  clock.now = () => NOW;
  const t = createTestDb();
  const hooks: D1Hooks = {};
  const limits = { write: new FakeRateLimit(10), read: new FakeRateLimit(60), admin: new FakeRateLimit(120) };
  const env = {
    DB: hookedD1(t, hooks),
    RL_WRITE: limits.write,
    RL_READ: limits.read,
    RL_ADMIN: limits.admin,
    MODE: "demo",
    PUBLIC_URL: "https://slotiva.example.workers.dev",
    BOT_USERNAME: "slotiva_bot",
    DEFAULT_TIMEZONE: "Europe/Kyiv",
    CONTACT_LINKS: "[]",
    INITIAL_ADMIN_IDS: "",
    PAYMENT_PROVIDER: "mono",
    DEV_TELEGRAM_ID: "",
    TELEGRAM_API_ROOT: process.env.SLOTIVA_TEST_TG_ROOT ?? "",
    BOT_TOKEN,
    WEBHOOK_SECRET: "s3cret",
    LINK_SECRET,
    ...over,
  } as unknown as Env;
  return {
    t,
    env,
    hooks,
    limits,
    as(user, opts = {}) {
      return async (method, path, body, headers = {}) => {
        const initData = await signInitData(user, opts.authDateSec ?? Math.floor(clock.now() / 1000) - 60, BOT_TOKEN, opts.startParam);
        return call(env, method, path, body, { Authorization: `tma ${initData}`, ...headers });
      };
    },
  };
}

export async function call(env: Env, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await app.request(path, init, env);
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON (.ics) */
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

/** Production salon (preset "salon", catalog in D1) — one tenant for every user. */
export async function productionSalon(api: TestApi): Promise<Tenant> {
  const tenant = await createTenant(api.t.db, "prod", {
    mode: "production",
    ownerTgId: null,
    preset: "salon",
    timezone: "Europe/Kyiv",
    defaultLang: "uk",
    now: NOW,
    seed: 1,
    demoDay: null,
  });
  await materializeCatalog(api.t.db, tenant.id, presetCatalog("salon", tenant.id));
  return tenant;
}

/** Makes a Telegram user a member of the tenant (users row first: memberships reference it). */
export async function makeMember(api: TestApi, tenantId: string, user: TgUser, role: "admin" | "master", masterId: string | null = null) {
  await api.as(user)("GET", "/api/me"); // creates the users row
  await addMembership(api.t.db, tenantId, user.id, role, masterId);
}

export const OKSANA = (tenantId: string) => `${tenantId}:m:oksana`;
export const MARYNA = (tenantId: string) => `${tenantId}:m:maryna`;
export const SVC = (tenantId: string, key: string) => `${tenantId}:svc:${key}`;

let keySeq = 0;
export const idemKey = () => `test-key-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

/** Body of POST /api/bookings. */
export function bookingBody(tenantId: string, startAt: number, over: Record<string, unknown> = {}) {
  return {
    services: [SVC(tenantId, "manicure-classic")],
    master: OKSANA(tenantId),
    startAt,
    name: "Олена",
    idempotencyKey: idemKey(),
    ...over,
  };
}
