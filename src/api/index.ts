// /api/* — the Mini App's API (06-architecture §7). Every route: initData auth → tenant + roles → handler.
// Errors: { error: { code } } only (errors.ts).
import { Hono, type Context } from "hono";
import { logError } from "../core/log";
import { authenticate, requireAdmin, requireDemo, requireMaster } from "./auth";
import { adminRoutes } from "./admin";
import { clientRoutes } from "./client";
import { demoRoutes } from "./demo";
import { demoBudget } from "./demoBudget";
import { masterRoutes } from "./master";
import type { AppEnv } from "./context";
import { ApiError, errorResponse } from "./errors";
import { rateLimit } from "./rateLimit";

/** ApiError → its code; anything else → INTERNAL + requestId (details only in the log, 08-quality §3.5). */
export function handleApiError(err: unknown, c: Context): Response {
  if (err instanceof ApiError) return errorResponse(err.code, err.details);
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID().slice(0, 8);
  logError("api", err, { kind: `${c.req.method} ${new URL(c.req.url).pathname}`, requestId });
  return errorResponse("INTERNAL", { requestId });
}

export const api = new Hono<AppEnv>();

api.onError(handleApiError);
api.use("*", authenticate);

// Screens that only read: a soft limit too, every request costs D1 reads.
for (const path of ["/me", "/salon", "/bookings/my", "/master/*"]) api.use(path, rateLimit("screen"));
api.use("*", demoBudget);

api.route("/", clientRoutes);

// Role groups (AC-03): the guards run before the groups' routes.
api.use("/admin/*", requireAdmin, rateLimit("admin"));
api.use("/master/*", requireMaster);
api.use("/demo/*", requireDemo);

api.route("/admin", adminRoutes);
api.route("/master", masterRoutes);
api.route("/demo", demoRoutes);

api.all("*", () => errorResponse("NOT_FOUND"));
