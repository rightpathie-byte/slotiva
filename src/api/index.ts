// /api/* — the Mini App's API (06-architecture §7). Every route: initData auth → tenant + roles → handler.
// Errors: { error: { code } } only (errors.ts).
import { Hono, type Context } from "hono";
import { z } from "zod";
import { dayRangeUtc, diffDays } from "../core/time";
import { logError } from "../core/log";
import { authenticate, requireAdmin, requireDemo, requireMaster } from "./auth";
import { clientRoutes, readQuery } from "./client";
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

api.route("/", clientRoutes);

// Role groups (AC-03). Admin routes arrive in stage 6; the guard is in place already.
api.use("/admin/*", requireAdmin, rateLimit("admin"));
api.use("/master/*", requireMaster);
api.use("/demo/*", requireDemo);

const masterScheduleQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** The master's own bookings only (AC-04): the master id comes from the membership, never from the request. */
api.get("/master/schedule", async (c) => {
  const ctx = c.var.ctx;
  const q = readQuery(c, masterScheduleQuery);
  const span = diffDays(q.from, q.to);
  if (span < 0 || span > 31) return errorResponse("VALIDATION", { fields: ["to"] });
  const tz = ctx.tenant.timezone;
  const window = { from: dayRangeUtc(q.from, tz).from, to: dayRangeUtc(q.to, tz).to };
  const rows = await ctx.source.bookingsForSchedule(ctx.tenant, window, ctx.roles.masterId ?? undefined);
  return c.json({
    bookings: rows.map((b) => ({
      id: b.id,
      synthetic: b.synthetic,
      startAt: b.startAt,
      endAt: b.endAt,
      status: b.status,
      clientName: b.clientName,
      items: b.items.map((i) => ({ serviceId: i.serviceId, name: { uk: i.nameUk, en: i.nameEn } })),
      version: b.version,
    })),
  });
});

api.all("*", () => errorResponse("NOT_FOUND"));
