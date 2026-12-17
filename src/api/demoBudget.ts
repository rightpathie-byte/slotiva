// DM-08 (decision 122): D1 allows 100 000 written rows a day for the whole demo. Every visitor has a daily allowance of
// changes, so that nobody spends it alone; the dear ones (a reset drops and later copies the whole catalog) cost more.
import type { MiddlewareHandler } from "hono";
import { countDemoChanges } from "../db/repos/demo";
import type { AppEnv } from "./context";
import { fail } from "./errors";

/** Per visitor and demo day: 300 ordinary changes, or 30 resets. An honest visitor makes a few dozen. */
export const MAX_DEMO_CHANGES = 300;
const HEAVY = 10;
const HEAVY_PATH = /^\/api\/(demo\/(reset|preset)|admin\/masters(\/(?!order$)[^/]+)?(\/hours)?)$/;

export const demoBudget: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { db, tenant } = c.var.ctx;
  if (tenant.mode === "demo" && c.req.method !== "GET") {
    const weight = HEAVY_PATH.test(c.req.path) ? HEAVY : 1;
    if (!(await countDemoChanges(db, tenant.id, weight, MAX_DEMO_CHANGES))) fail("DEMO_LIMIT");
  }
  await next();
};
