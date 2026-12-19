// Auth middleware for /api/*: initData → user → tenant → roles (06-architecture §7.1, 08-quality §3.1).
import type { MiddlewareHandler } from "hono";
import { parseSettings } from "../../shared/types";
import { dataSourceFor } from "../data/source";
import { needsDailyReset, refreshSandbox, tenantForUser } from "../data/tenant";
import { getDb, type Db } from "../db/client";
import { findDemoTenantByOwner, rolesOf, touchTenant, TOUCH_INTERVAL_MS } from "../db/repos/tenants";
import { getUser, syncUser } from "../db/repos/users";
import type { Tenant } from "../db/schema";
import type { Env } from "../env";
import { langFromTelegram } from "../texts/i18n";
import { sourceOf, tellNewVisitor } from "../bot/visitor";
import { inBackground } from "./background";
import { clock, type AppEnv, type Roles } from "./context";
import { parseContactLinks } from "../bot/keyboards";
import { ApiError, fail } from "./errors";
import { verifyInitData, type TelegramWebAppUser } from "./initData";

/** Header: `Authorization: tma <initData>`. */
const TMA_RE = /^tma (.+)$/;

async function verifiedTgUser(header: string | undefined, botToken: string, now: number): Promise<{ tgUser: TelegramWebAppUser; startParam: string | null }> {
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
  return { tgUser: res.user, startParam: res.startParam };
}

function initialAdmins(env: Pick<Env, "INITIAL_ADMIN_IDS">): Set<number> {
  return new Set(
    env.INITIAL_ADMIN_IDS.split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isSafeInteger(n) && n > 0),
  );
}

/** The user's roles in the tenant: memberships, plus INITIAL_ADMIN_IDS in production. Also used by the bot. */
export async function resolveRoles(db: Db, env: Pick<Env, "INITIAL_ADMIN_IDS">, tenant: Pick<Tenant, "id" | "mode">, tgId: number): Promise<Roles> {
  const memberRows = await rolesOf(db, tenant.id, tgId);
  return {
    admin: memberRows.some((r) => r.role === "admin") || (tenant.mode === "production" && initialAdmins(env).has(tgId)),
    masterId: memberRows.find((r) => r.role === "master")?.masterId ?? null,
  };
}

export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const now = clock.now();
  const env = c.env;
  const { tgUser, startParam } = await verifiedTgUser(c.req.header("Authorization"), env.BOT_TOKEN, now);
  const db = getDb(env.DB);

  // User and (demo) sandbox lookups are independent: run them together.
  const [existingUser, demoTenant] = await Promise.all([
    getUser(db, tgUser.id),
    env.MODE === "demo" ? findDemoTenantByOwner(db, tgUser.id) : Promise.resolve(null),
  ]);
  let isNewUser = false;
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
    () => (isNewUser = true),
  );
  if (isNewUser) await inBackground(c, tellNewVisitor(env, db, user, sourceOf(startParam), now));

  let tenant: Tenant;
  try {
    tenant = await tenantForUser(db, env, user, now, env.MODE === "demo" ? demoTenant : undefined);
  } catch (e) {
    // No sandbox, no /me: the screen gets the developer's contacts with the refusal.
    if (e instanceof ApiError && e.code === "DEMO_BUSY") fail("DEMO_BUSY", { links: parseContactLinks(env.CONTACT_LINKS) });
    throw e;
  }
  if (needsDailyReset(tenant, env, now)) tenant = await refreshSandbox(db, env, tenant, now, { onlyIfOlder: true });

  const roles = await resolveRoles(db, env, tenant, user.tgId);

  if (tenant.lastActiveAt < now - TOUCH_INTERVAL_MS) await touchTenant(db, tenant.id, now);

  c.set("ctx", {
    tgUser,
    user,
    tenant,
    settings: parseSettings(tenant.settings),
    roles,
    db,
    source: dataSourceFor(db, tenant, now),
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
