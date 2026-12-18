// /api/demo/* (06-architecture §7.5): another niche, another style, «Скинути демо». Demo only (requireDemo).
// Each answers with the new /me, so the Mini App repaints after one request (DM-07).
import { Hono, type Context } from "hono";
import { demoPresetSchema, demoThemeSchema, parseSettings } from "../../shared/types";
import { refreshSandbox } from "../data/tenant";
import { findClientByTg } from "../db/repos/clients";
import { setSandboxTheme } from "../db/repos/demo";
import type { Tenant } from "../db/schema";
import { resolveRoles } from "./auth";
import { readJson } from "./client";
import type { AppEnv } from "./context";
import { meDto } from "./dto";
import { fail } from "./errors";
import { rateLimit } from "./rateLimit";

export const demoRoutes = new Hono<AppEnv>();

async function answer(c: Context<AppEnv>, tenant: Tenant) {
  const ctx = c.var.ctx;
  const [roles, client] = await Promise.all([resolveRoles(ctx.db, c.env, tenant, ctx.user.tgId), findClientByTg(ctx.db, tenant.id, ctx.user.tgId)]);
  return c.json({ me: meDto({ ...ctx, tenant, roles, settings: parseSettings(tenant.settings) }, client, c.env.CONTACT_LINKS) });
}

demoRoutes.use("*", async (c, next) => {
  if (!c.var.ctx.roles.admin) fail("FORBIDDEN");
  await next();
});

demoRoutes.post("/preset", rateLimit("demo"), async (c) => {
  const { preset } = await readJson(c, demoPresetSchema);
  const { db, tenant, now } = c.var.ctx;
  return answer(c, preset === tenant.preset ? tenant : await refreshSandbox(db, c.env, tenant, now, { preset }));
});

// One row and nothing else: as many as a person can tap (DM-10).
demoRoutes.post("/theme", rateLimit("screen"), async (c) => {
  const { theme } = await readJson(c, demoThemeSchema);
  const { db, tenant } = c.var.ctx;
  if (theme !== tenant.theme) await setSandboxTheme(db, tenant.id, theme);
  return answer(c, { ...tenant, theme });
});

demoRoutes.post("/reset", rateLimit("demo"), async (c) => {
  const { db, tenant, now } = c.var.ctx;
  return answer(c, await refreshSandbox(db, c.env, tenant, now));
});
