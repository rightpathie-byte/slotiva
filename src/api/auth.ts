// Auth middleware for /api/*: initData → user → tenant → roles (06-architecture §7.1, 08-quality §3.1).
import type { MiddlewareHandler } from "hono";
import { parseSettings } from "../../shared/types";
import { newId } from "../core/ids";
import { localDate } from "../core/time";
import { dataSourceFor } from "../data/source";
import { getDb, type Db } from "../db/client";
import type { Tenant, User } from "../db/schema";
import { addMembership, createTenant, findDemoTenantByOwner, findProductionTenant, rolesOf, touchTenant, TOUCH_INTERVAL_MS } from "../db/repos/tenants";
import { getUser, syncUser } from "../db/repos/users";
import type { Env } from "../env";
import { DEFAULT_PRESET, getPreset } from "../presets";
import { presetItemId } from "../core/ids";
import { langFromTelegram } from "../texts/i18n";
import { clock, type AppEnv, type Roles } from "./context";
import { fail } from "./errors";
import { verifyInitData, type TelegramWebAppUser } from "./initData";

/** Header: `Authorization: tma <initData>`. */
const TMA_RE = /^tma (.+)$/;

async function verifiedTgUser(header: string | undefined, botToken: string, now: number): Promise<TelegramWebAppUser> {
  const m = TMA_RE.exec(header ?? "");
  if (!m?.[1]) fail("UNAUTHORIZED");
  let res: Awaited<ReturnType<typeof verifyInitData>>;
  try {
    res = await verifyInitData(m[1], botToken, Math.floor(now / 1000));
  } catch {
    fail("UNAUTHORIZED"); // e.g. `user` is not JSON
  }
  if (!res.ok) fail(res.reason === "expired" ? "INIT_DATA_EXPIRED" : "UNAUTHORIZED");
  if (!Number.isSafeInteger(res.user.id) || typeof res.user.first_name !== "string") fail("UNAUTHORIZED");
  return res.user;
}

/** A new demo sandbox: tenant of the default preset + the visitor as admin and as the preset's demo master (F-D1). */
async function createSandbox(db: Db, env: Env, user: User, now: number): Promise<Tenant> {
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

function initialAdmins(env: Env): Set<number> {
  return new Set(
    env.INITIAL_ADMIN_IDS.split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isSafeInteger(n) && n > 0),
  );
}

export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const now = clock.now();
  const env = c.env;
  const tgUser = await verifiedTgUser(c.req.header("Authorization"), env.BOT_TOKEN, now);
  const db = getDb(env.DB);

  // User and (demo) sandbox lookups are independent: run them together.
  const [existingUser, demoTenant] = await Promise.all([
    getUser(db, tgUser.id),
    env.MODE === "demo" ? findDemoTenantByOwner(db, tgUser.id) : Promise.resolve(null),
  ]);
  const user = await syncUser(
    db,
    {
      tgId: tgUser.id,
      firstName: tgUser.first_name.slice(0, 64),
      lastName: tgUser.last_name?.slice(0, 64) ?? null,
      username: tgUser.username?.slice(0, 64) ?? null,
      lang: langFromTelegram(tgUser.language_code),
    },
    existingUser,
    now,
  );

  let tenant: Tenant | null;
  if (env.MODE === "demo") tenant = demoTenant ?? (await createSandbox(db, env, user, now));
  else tenant = await findProductionTenant(db);
  if (!tenant) throw new Error("No production tenant: run init-tenant");

  const memberRows = await rolesOf(db, tenant.id, user.tgId);
  const roles: Roles = {
    admin: memberRows.some((r) => r.role === "admin") || (tenant.mode === "production" && initialAdmins(env).has(user.tgId)),
    masterId: memberRows.find((r) => r.role === "master")?.masterId ?? null,
  };

  if (tenant.lastActiveAt < now - TOUCH_INTERVAL_MS) await touchTenant(db, tenant.id, now);

  c.set("ctx", {
    tgUser,
    user,
    tenant,
    settings: parseSettings(tenant.settings),
    roles,
    db,
    source: dataSourceFor(db, tenant),
    now,
  });
  await next();
};

/** /api/admin/* — admins only (AC-03). */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.ctx.roles.admin) fail("FORBIDDEN");
  await next();
};

/** /api/master/* — masters only (AC-03). */
export const requireMaster: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.ctx.roles.masterId) fail("FORBIDDEN");
  await next();
};

/** /api/demo/* exists only in demo mode (AC-06). */
export const requireDemo: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.env.MODE !== "demo") fail("NOT_FOUND");
  await next();
};
