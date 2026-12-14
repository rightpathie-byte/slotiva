// Which salon a Telegram user talks to — shared by the Mini App API (src/api/auth.ts) and the bot.
// Demo: the visitor's own sandbox, created on first contact (F-D1). Production: the one salon.
import { newId, presetItemId } from "../core/ids";
import { localDate } from "../core/time";
import type { Db } from "../db/client";
import { addMembership, createTenant, findDemoTenantByOwner, findProductionTenant } from "../db/repos/tenants";
import type { Tenant, User } from "../db/schema";
import type { Env } from "../env";
import { DEFAULT_PRESET, getPreset } from "../presets";

/** A new demo sandbox: tenant of the default preset + the visitor as admin and as the preset's demo master (F-D1). */
export async function createSandbox(db: Db, env: Pick<Env, "DEFAULT_TIMEZONE">, user: User, now: number): Promise<Tenant> {
  const tenant = await createTenant(db, newId(), {
    mode: "demo",
    ownerTgId: user.tgId,
    preset: DEFAULT_PRESET,
    timezone: env.DEFAULT_TIMEZONE,
    defaultLang: user.lang,
    now,
    seed: 1 + Math.floor(Math.random() * 2_147_483_646),
    demoDay: localDate(now, env.DEFAULT_TIMEZONE),
  });
  // createTenant returns the existing sandbox if a parallel first request made one; memberships are upserts.
  const masterId = presetItemId(tenant.id, "m", getPreset(tenant.preset).demoMasterKey);
  await addMembership(db, tenant.id, user.tgId, "admin");
  await addMembership(db, tenant.id, user.tgId, "master", masterId);
  return tenant;
}

/**
 * The user's salon. `demoTenant` = the sandbox already looked up in this request (undefined = not looked up yet).
 * Throws in production without a salon (scripts/init-tenant.ts was not run).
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
