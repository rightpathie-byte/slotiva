// /api/admin: services, categories, masters and their order (A-05, A-06), weekly hours (A-07).
// Every edit starts with ensureCatalogInDb: a demo salon's catalog is copied to D1 on the first one (DM-05).
// Deleting something with future bookings is refused with HAS_BOOKINGS {n} (E10): the Mini App offers to hide it.
import { Hono, type Context } from "hono";
import {
  categoryInputSchema,
  hoursInputSchema,
  masterInputSchema,
  orderSchema,
  serviceInputSchema,
  TIME_HOLDING_STATUSES,
  type AdminCatalogDto,
  type AdminHoursDto,
} from "../../../shared/types";
import { outsideNewWeek, weekIssue } from "../../core/hours";
import { MINUTE_MS } from "../../core/time";
import type { Catalog, ScheduleBooking } from "../../data/types";
import { timeOffFor } from "../../db/repos/catalog";
import {
  insertCategory,
  insertMaster,
  insertService,
  removeCategory,
  reorder,
  replaceWeek,
  softDeleteMaster,
  softDeleteService,
  updateCategory,
  updateMaster,
  updateService,
} from "../../db/repos/catalogEdit";
import { getPreset } from "../../presets";
import { readJson } from "../client";
import type { ApiCtx, AppEnv } from "../context";
import { fail } from "../errors";
import { adminMasterDto, timeOffDto } from "./dto";

const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Time-holding bookings that have not started yet. Admins may book by hand beyond the clients' horizon, so production
 * looks a year ahead; a demo salon only as far as synthetic visits matter.
 */
export async function futureBookings(ctx: ApiCtx, masterId?: string): Promise<ScheduleBooking[]> {
  const days = ctx.tenant.mode === "demo" ? ctx.settings.horizonDays + 1 : 366;
  const rows = await ctx.source.bookingsForSchedule(ctx.tenant, { from: ctx.now + 1, to: ctx.now + days * DAY_MS }, masterId);
  return rows.filter((b) => (TIME_HOLDING_STATUSES as readonly string[]).includes(b.status));
}

export const catalogRoutes = new Hono<AppEnv>();

async function catalogDto(c: Context<AppEnv>): Promise<AdminCatalogDto> {
  const ctx = c.var.ctx;
  const catalog = await ctx.source.catalog(ctx.tenant);
  const preset = getPreset(ctx.tenant.preset);
  const icons = [...preset.categories, ...preset.services].map((x) => x.icon);
  return {
    categories: catalog.categories.map((x) => ({ id: x.id, name: { uk: x.nameUk, en: x.nameEn }, icon: x.icon, sort: x.sort })),
    services: catalog.services.map((s) => ({
      id: s.id,
      categoryId: s.categoryId,
      name: { uk: s.nameUk, en: s.nameEn },
      priceMinor: s.priceMinor,
      durationMin: s.durationMin,
      paymentMode: s.paymentMode,
      icon: s.icon,
      sort: s.sort,
      visible: s.visible,
    })),
    masters: catalog.masters.map(adminMasterDto),
    icons: [...new Set([...icons, ...catalog.categories.map((x) => x.icon), ...catalog.services.map((x) => x.icon)])],
  };
}

/** The catalog to edit, now surely in D1. */
async function editable(ctx: ApiCtx): Promise<Catalog> {
  await ctx.source.ensureCatalogInDb(ctx.tenant);
  return ctx.source.catalog(ctx.tenant);
}

function mustHave<T extends { id: string }>(list: readonly T[], id: string): T {
  return list.find((x) => x.id === id) ?? fail("NOT_FOUND");
}

const nextSort = (list: readonly { sort: number }[]) => list.reduce((max, x) => Math.max(max, x.sort + 1), 0);

catalogRoutes.get("/catalog", async (c) => c.json(await catalogDto(c)));

// ── Категорії ───────────────────────────────────────────────────────────────

catalogRoutes.post("/categories", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, categoryInputSchema);
  const catalog = await editable(ctx);
  const id = await insertCategory(ctx.db, ctx.tenant.id, { ...body, nameEn: body.nameEn || body.nameUk }, nextSort(catalog.categories));
  return c.json({ id, catalog: await catalogDto(c) }, 201);
});

catalogRoutes.patch("/categories/:id", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, categoryInputSchema);
  const { id } = mustHave((await editable(ctx)).categories, c.req.param("id"));
  await updateCategory(ctx.db, ctx.tenant.id, id, { ...body, nameEn: body.nameEn || body.nameUk });
  return c.json({ id, catalog: await catalogDto(c) });
});

/** A category with services stays: move or delete them first. */
catalogRoutes.delete("/categories/:id", async (c) => {
  const ctx = c.var.ctx;
  const catalog = await editable(ctx);
  const { id } = mustHave(catalog.categories, c.req.param("id"));
  if (catalog.services.some((s) => s.categoryId === id)) fail("VALIDATION", { fields: ["services"] });
  await removeCategory(ctx.db, ctx.tenant.id, id);
  return c.json({ id, catalog: await catalogDto(c) });
});

// ── Послуги ─────────────────────────────────────────────────────────────────

catalogRoutes.post("/services", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, serviceInputSchema);
  const catalog = await editable(ctx);
  if (!catalog.categories.some((x) => x.id === body.categoryId)) fail("VALIDATION", { fields: ["categoryId"] });
  const id = await insertService(ctx.db, ctx.tenant.id, { ...body, nameEn: body.nameEn || body.nameUk }, nextSort(catalog.services));
  return c.json({ id, catalog: await catalogDto(c) }, 201);
});

/** Bookings keep their own copy of name, price and duration (E9), so an edit never touches them. */
catalogRoutes.patch("/services/:id", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, serviceInputSchema);
  const catalog = await editable(ctx);
  const { id } = mustHave(catalog.services, c.req.param("id"));
  if (!catalog.categories.some((x) => x.id === body.categoryId)) fail("VALIDATION", { fields: ["categoryId"] });
  await updateService(ctx.db, ctx.tenant.id, id, { ...body, nameEn: body.nameEn || body.nameUk });
  return c.json({ id, catalog: await catalogDto(c) });
});

catalogRoutes.get("/services/:id/upcoming", async (c) => {
  const id = c.req.param("id");
  const list = await futureBookings(c.var.ctx);
  return c.json({ n: list.filter((b) => b.items.some((i) => i.serviceId === id)).length });
});

catalogRoutes.delete("/services/:id", async (c) => {
  const ctx = c.var.ctx;
  const { id } = mustHave((await editable(ctx)).services, c.req.param("id"));
  const n = (await futureBookings(ctx)).filter((b) => b.items.some((i) => i.serviceId === id)).length;
  if (n > 0) fail("HAS_BOOKINGS", { n });
  await softDeleteService(ctx.db, ctx.tenant.id, id, ctx.now);
  return c.json({ id, catalog: await catalogDto(c) });
});

// ── Майстри ─────────────────────────────────────────────────────────────────

catalogRoutes.post("/masters", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, masterInputSchema);
  const catalog = await editable(ctx);
  if (!body.serviceIds.every((s) => catalog.services.some((x) => x.id === s))) fail("VALIDATION", { fields: ["serviceIds"] });
  const id = await insertMaster(ctx.db, ctx.tenant.id, { ...body, titleEn: body.titleEn || body.titleUk }, catalog.location.id, nextSort(catalog.masters));
  return c.json({ id, catalog: await catalogDto(c) }, 201);
});

catalogRoutes.patch("/masters/:id", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, masterInputSchema);
  const catalog = await editable(ctx);
  const master = mustHave(catalog.masters, c.req.param("id"));
  if (!body.serviceIds.every((s) => catalog.services.some((x) => x.id === s))) fail("VALIDATION", { fields: ["serviceIds"] });
  await updateMaster(ctx.db, ctx.tenant.id, master.id, { ...body, titleEn: body.titleEn || body.titleUk }, master.serviceIds);
  return c.json({ id: master.id, catalog: await catalogDto(c) });
});

catalogRoutes.get("/masters/:id/upcoming", async (c) => c.json({ n: (await futureBookings(c.var.ctx, c.req.param("id"))).length }));

catalogRoutes.delete("/masters/:id", async (c) => {
  const ctx = c.var.ctx;
  const { id } = mustHave((await editable(ctx)).masters, c.req.param("id"));
  const n = (await futureBookings(ctx, id)).length;
  if (n > 0) fail("HAS_BOOKINGS", { n });
  await softDeleteMaster(ctx.db, ctx.tenant.id, id, ctx.now);
  return c.json({ id, catalog: await catalogDto(c) });
});

// ── Порядок ─────────────────────────────────────────────────────────────────

const ORDER_TABLES = { services: "services", masters: "masters", categories: "service_categories" } as const;

catalogRoutes.put("/:what{services|masters|categories}/order", async (c) => {
  const ctx = c.var.ctx;
  const { ids } = await readJson(c, orderSchema);
  await ctx.source.ensureCatalogInDb(ctx.tenant);
  await reorder(ctx.db, ctx.tenant.id, ORDER_TABLES[c.req.param("what") as keyof typeof ORDER_TABLES], ids);
  return c.json(await catalogDto(c));
});

// ── Графік (A-07) ───────────────────────────────────────────────────────────

async function hoursDto(ctx: ApiCtx, masterId: string): Promise<AdminHoursDto> {
  const catalog = await ctx.source.catalog(ctx.tenant);
  mustHave(catalog.masters, masterId);
  const off = await timeOffFor(ctx.db, ctx.tenant.id, [masterId], { from: ctx.now, to: Number.MAX_SAFE_INTEGER });
  const week = (list: Catalog["hours"]) => list.filter((r) => r.masterId === masterId).map((r) => ({ weekday: r.weekday, startMin: r.startMin, endMin: r.endMin }));
  return { masterId, hours: week(catalog.hours), breaks: week(catalog.breaks), timeOff: off.sort((a, b) => a.startAt - b.startAt).map(timeOffDto) };
}

catalogRoutes.get("/masters/:id/hours", async (c) => c.json(await hoursDto(c.var.ctx, c.req.param("id"))));

/** The whole week at once. Future bookings that would fall outside it block the change (E20). */
catalogRoutes.put("/masters/:id/hours", async (c) => {
  const ctx = c.var.ctx;
  const masterId = c.req.param("id");
  const week = await readJson(c, hoursInputSchema);
  const issue = weekIssue(week);
  if (issue) fail("VALIDATION", { fields: [issue] });
  const before = await hoursDto(ctx, masterId);
  const n = outsideNewWeek(await futureBookings(ctx, masterId), before, week, ctx.tenant.timezone).length;
  if (n > 0) fail("HAS_BOOKINGS", { n });
  await ctx.source.ensureCatalogInDb(ctx.tenant);
  await replaceWeek(ctx.db, ctx.tenant.id, masterId, week);
  return c.json(await hoursDto(ctx, masterId));
});
