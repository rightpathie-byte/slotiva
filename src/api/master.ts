// /api/master/* (06-architecture §7.4, M-01, M-02). The master id comes from the membership, never from the
// request (AC-04): another master's booking is simply "not found".
import { Hono } from "hono";
import { adminScheduleQuerySchema, versionSchema, type MasterScheduleDto } from "../../shared/types";
import { dayRangeUtc, diffDays } from "../core/time";
import { bookingItemsFor, getBooking } from "../db/repos/bookings";
import { clientRow } from "../db/repos/clients";
import { markVisit, syntheticBooking } from "./admin/actions";
import { adminBookingDto, bookingRowDto } from "./admin/dto";
import { syncSheetLater } from "./background";
import { readJson, readQuery } from "./client";
import type { AppEnv } from "./context";
import { fail } from "./errors";

export const masterRoutes = new Hono<AppEnv>();

function myMasterId(c: { var: { ctx: { roles: { masterId: string | null } } } }): string {
  const id = c.var.ctx.roles.masterId;
  if (!id) fail("FORBIDDEN");
  return id;
}

masterRoutes.get("/schedule", async (c) => {
  const ctx = c.var.ctx;
  const masterId = myMasterId(c);
  const q = readQuery(c, adminScheduleQuerySchema);
  const span = diffDays(q.from, q.to);
  if (span < 0 || span > 31) fail("VALIDATION", { fields: ["to"] });
  const tz = ctx.tenant.timezone;
  const window = { from: dayRangeUtc(q.from, tz).from, to: dayRangeUtc(q.to, tz).to };
  const rows = await ctx.source.bookingsForSchedule(ctx.tenant, window, masterId);
  const out: MasterScheduleDto = { masterId, bookings: rows.map(adminBookingDto) };
  return c.json(out);
});

for (const mark of ["arrived", "no-show"] as const) {
  masterRoutes.post(`/bookings/:id/${mark}`, async (c) => {
    const ctx = c.var.ctx;
    const masterId = myMasterId(c);
    const id = c.req.param("id");
    const { version } = await readJson(c, versionSchema);
    const res = await markVisit(ctx, id, mark, version, masterId);
    await syncSheetLater(c, id);
    const syn = await syntheticBooking(ctx, id);
    if (syn) return c.json({ booking: adminBookingDto(syn), noShows: null });
    const b = await getBooking(ctx.db, ctx.tenant.id, id);
    if (!b) fail("NOT_FOUND");
    const [row, items] = await Promise.all([clientRow(ctx.db, ctx.tenant.id, b.clientId), bookingItemsFor(ctx.db, ctx.tenant.id, [b.id])]);
    return c.json({ booking: bookingRowDto(b, items.get(b.id) ?? [], row), noShows: res.noShows });
  });
}
