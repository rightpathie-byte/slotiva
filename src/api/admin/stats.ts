// GET /api/admin/stats?from&to (A-09). Both periods are read in one go: the previous one ends where this one starts.
import { Hono } from "hono";
import { statsQuerySchema, type StatsDto } from "../../../shared/types";
import { dailyCounts, figures, loadPct, MAX_STATS_DAYS, previousPeriod, topServices, workMinutes } from "../../core/stats";
import { dayRangeUtc, diffDays } from "../../core/time";
import { timeOffFor } from "../../db/repos/catalog";
import { readQuery } from "../client";
import type { AppEnv } from "../context";
import { fail } from "../errors";

export const statsRoutes = new Hono<AppEnv>();

statsRoutes.get("/stats", async (c) => {
  const { db, tenant, source, now } = c.var.ctx;
  const { from, to } = readQuery(c, statsQuerySchema);
  const span = diffDays(from, to);
  if (!(span >= 0 && span < MAX_STATS_DAYS)) fail("VALIDATION", { fields: ["to"] });
  const tz = tenant.timezone;
  const prev = previousPeriod(from, to);
  const start = dayRangeUtc(from, tz).from;
  const window = { from: dayRangeUtc(prev.from, tz).from, to: dayRangeUtc(to, tz).to };
  const [inputs, catalog] = await Promise.all([source.statsInputs(tenant, window), source.catalog(tenant)]);
  const timeOff = await timeOffFor(db, tenant.id, catalog.masters.map((m) => m.id), { from: start, to: window.to });

  const current = inputs.bookings.filter((b) => b.startAt >= start);
  const before = inputs.bookings.filter((b) => b.startAt < start);
  const ratings = (after: boolean) => inputs.reviews.filter((r) => r.createdAt >= start === after).map((r) => r.rating);
  const ofMaster = new Map<string, typeof current>();
  for (const b of current) {
    const list = ofMaster.get(b.masterId);
    if (list) list.push(b);
    else ofMaster.set(b.masterId, [b]);
  }
  const out: StatsDto = {
    from,
    to,
    current: figures(current, ratings(true), now),
    previous: figures(before, ratings(false), now),
    days: dailyCounts(current, from, to, tz, now),
    topServices: topServices(current, now),
    masters: catalog.masters
      .map((m) => ({ id: m.id, name: m.name, visible: m.visible, loadPct: loadPct(ofMaster.get(m.id) ?? [], m.id, workMinutes(m.id, from, to, tz, { hours: catalog.hours, breaks: catalog.breaks, timeOff }), now) }))
      .filter((m) => m.visible || m.loadPct > 0)
      .sort((a, b) => b.loadPct - a.loadPct)
      .map(({ id, name, loadPct: pct }) => ({ id, name, loadPct: pct })),
  };
  return c.json(out);
});
