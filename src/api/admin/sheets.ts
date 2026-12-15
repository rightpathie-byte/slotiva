// GET /api/admin/sheets, POST /api/admin/sheets/connect (A-10, F-A11).
import { Hono } from "hono";
import { sheetsConnectSchema, type SheetsDto } from "../../../shared/types";
import { sheetHeader, sheetLang, spreadsheetId, spreadsheetUrl } from "../../core/sheetRow";
import { failingJobs } from "../../db/repos/jobs";
import { patchTenant } from "../../db/repos/tenants";
import type { Tenant } from "../../db/schema";
import type { Env } from "../../env";
import { prepareSheet, serviceAccount, SheetsError } from "../../integrations/sheets";
import { sheetOf } from "../../scheduler/enqueue";
import { reviveJobs } from "../../scheduler/queue";
import { readJson } from "../client";
import type { ApiCtx, AppEnv } from "../context";
import { fail } from "../errors";

export const sheetsRoutes = new Hono<AppEnv>();

async function sheetsDto(env: Env, ctx: ApiCtx, tenant: Tenant): Promise<SheetsDto> {
  const id = sheetOf(env, tenant);
  return {
    serviceEmail: serviceAccount(env)?.email ?? null,
    url: id ? spreadsheetUrl(id) : null,
    shared: tenant.mode === "demo",
    failing: id ? await failingJobs(ctx.db, tenant.id, "sheets_sync") : 0,
  };
}

sheetsRoutes.get("/sheets", async (c) => c.json(await sheetsDto(c.env, c.var.ctx, c.var.ctx.tenant)));

sheetsRoutes.post("/sheets/connect", async (c) => {
  const ctx = c.var.ctx;
  const { link } = await readJson(c, sheetsConnectSchema);
  if (ctx.tenant.mode === "demo" || !serviceAccount(c.env)) fail("FORBIDDEN");
  const id = spreadsheetId(link);
  if (!id) fail("VALIDATION", { fields: ["link"] });
  try {
    await prepareSheet(c.env, ctx.now, id, sheetHeader(sheetLang(ctx.tenant)));
  } catch (e) {
    if (e instanceof SheetsError && e.noAccess) fail("SHEETS_NO_ACCESS");
    throw e;
  }
  await patchTenant(ctx.db, ctx.tenant.id, { sheetsId: id });
  await reviveJobs(ctx.db, "sheets_sync", [ctx.tenant.id], ctx.now);
  return c.json(await sheetsDto(c.env, ctx, { ...ctx.tenant, sheetsId: id }));
});
