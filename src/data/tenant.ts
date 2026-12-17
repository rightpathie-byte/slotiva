// Which salon a Telegram user talks to — shared by the Mini App API (src/api/auth.ts) and the bot.
// Demo: the visitor's own sandbox, created on first contact (F-D1). Production: the one salon.
import { DEFAULT_SETTINGS, type PresetId } from "../../shared/types";
import { ApiError } from "../api/errors";
import { demoDayOf } from "../core/demo/day";
import { newId } from "../core/ids";
import { localDate } from "../core/time";
import type { Db } from "../db/client";
import { insertSandbox, resetSandbox } from "../db/repos/demo";
import { findDemoTenantByOwner, findProductionTenant, getTenant } from "../db/repos/tenants";
import type { Tenant, User } from "../db/schema";
import type { Env } from "../env";
import { DEFAULT_PRESET, presetTenantFields } from "../presets";

/**
 * New sandboxes per day for the whole bot. One visitor's full path (entry, a paid booking, its cancellation, the
 * removal of it all) writes ~115 D1 rows (tests/demo.test.ts, DM-06) of the 100 000 a day; the rest is left for returning visitors
 * and for those who edit the catalog (+~400).
 */
export const MAX_SANDBOXES_PER_DAY = 500;

/** A new demo sandbox: tenant of the default preset + the visitor as admin and as the preset's demo master (F-D1). */
export async function createSandbox(db: Db, env: Pick<Env, "DEFAULT_TIMEZONE">, user: User, now: number, limit = MAX_SANDBOXES_PER_DAY): Promise<Tenant> {
  const id = newId();
  const tz = env.DEFAULT_TIMEZONE;
  await insertSandbox(
    db,
    id,
    {
      id,
      mode: "demo",
      ownerTgId: user.tgId,
      ...presetTenantFields(DEFAULT_PRESET),
      timezone: tz,
      defaultLang: user.lang,
      settings: JSON.stringify(DEFAULT_SETTINGS),
      catalogMaterialized: 0,
      seed: 1 + Math.floor(Math.random() * 2_147_483_646),
      demoDay: demoDayOf(now, tz),
      demoChanges: 0,
      lastActiveAt: now,
      createdAt: now,
    },
    localDate(now, tz),
    limit,
  );
  const tenant = await findDemoTenantByOwner(db, user.tgId);
  if (!tenant) throw new ApiError("DEMO_BUSY");
  return tenant;
}

/**
 * The user's salon. `demoTenant` = the sandbox already looked up in this request (undefined = not looked up yet).
 * Throws in production without a salon (scripts/init-tenant.ts was not run), DEMO_BUSY over the day's limit.
 */
export async function tenantForUser(
  db: Db,
  env: Pick<Env, "MODE" | "DEFAULT_TIMEZONE">,
  user: User,
  now: number,
  demoTenant?: Tenant | null,
): Promise<Tenant> {
  let tenant: Tenant | null;
  if (env.MODE === "demo") {
    const found = demoTenant === undefined ? await findDemoTenantByOwner(db, user.tgId) : demoTenant;
    tenant = found ?? (await createSandbox(db, env, user, now));
  } else tenant = await findProductionTenant(db);
  if (!tenant) throw new Error("No production tenant: run init-tenant");
  return tenant;
}

/** «Скинути демо», another niche, or (`onlyIfOlder`) the first visit of a new demo day. Returns the fresh sandbox. */
export async function refreshSandbox(
  db: Db,
  env: Pick<Env, "DEFAULT_TIMEZONE">,
  tenant: Tenant,
  now: number,
  o: { preset?: PresetId; onlyIfOlder?: boolean } = {},
): Promise<Tenant> {
  const day = demoDayOf(now, env.DEFAULT_TIMEZONE);
  let current = tenant;
  // Twice: the first try does nothing if the catalog was copied to D1 after `tenant` had been read.
  for (let i = 0; i < 2; i++) {
    const done = await resetSandbox(db, current.id, current, { preset: o.preset ?? current.preset, day, timezone: env.DEFAULT_TIMEZONE, onlyIfOlder: o.onlyIfOlder ?? false });
    const fresh = await getTenant(db, tenant.id);
    if (!fresh) throw new ApiError("NOT_FOUND");
    current = fresh;
    if (done || (o.onlyIfOlder && (current.demoDay ?? "") >= day)) break;
  }
  return current;
}

/** The daily reset (F-D3) happens lazily, when the visitor opens the app; buttons in the chat keep working. */
export const needsDailyReset = (tenant: Tenant, env: Pick<Env, "DEFAULT_TIMEZONE">, now: number): boolean =>
  tenant.mode === "demo" && (tenant.demoDay ?? "") < demoDayOf(now, env.DEFAULT_TIMEZONE);
