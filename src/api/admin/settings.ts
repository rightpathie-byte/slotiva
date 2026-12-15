// GET / PATCH /api/admin/settings (A-11): salon profile, booking rules, style. Every change is saved at once, so a
// PATCH carries only what changed; rules are merged inside SQL (json_patch): two quick changes don't undo each other.
import { Hono } from "hono";
import { parseSettings, settingsPatchSchema, type AdminSettingsDto, type SettingsPatch } from "../../../shared/types";
import { normalizePhone } from "../../bot/handlers/contact";
import { adminsOf, getTenant, patchTenant, type TenantPatch } from "../../db/repos/tenants";
import type { Tenant } from "../../db/schema";
import { readJson } from "../client";
import type { ApiCtx, AppEnv } from "../context";
import { fail } from "../errors";

export const settingsRoutes = new Hono<AppEnv>();

async function settingsDto(ctx: ApiCtx, tenant: Tenant): Promise<AdminSettingsDto> {
  return {
    salon: {
      name: tenant.name,
      descriptionUk: tenant.descriptionUk,
      descriptionEn: tenant.descriptionEn,
      address: tenant.address ?? "",
      addressEn: tenant.addressEn ?? "",
      geo: tenant.lat !== null && tenant.lng !== null ? { lat: tenant.lat, lng: tenant.lng } : null,
      phone: tenant.phone ?? "",
      instagram: tenant.instagram ?? "",
      timezone: tenant.timezone,
      defaultLang: tenant.defaultLang,
    },
    rules: parseSettings(tenant.settings),
    theme: tenant.theme,
    admins: await adminsOf(ctx.db, tenant.id),
  };
}

/** "@name", "name" or a profile link → "name"; "" → null. Anything else is refused. */
export function instagramName(raw: string): string | null {
  const v = raw.trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  if (!v && !raw.trim()) return null;
  if (!/^[\w.]{1,30}$/.test(v)) fail("VALIDATION", { fields: ["salon.instagram"] });
  return v;
}

function tenantPatch(p: SettingsPatch): TenantPatch {
  const s = p.salon ?? {};
  const out: TenantPatch = {};
  if (p.theme) out.theme = p.theme;
  if (s.name !== undefined) out.name = s.name;
  if (s.descriptionUk !== undefined) out.descriptionUk = s.descriptionUk;
  if (s.descriptionEn !== undefined) out.descriptionEn = s.descriptionEn;
  if (s.address !== undefined) out.address = s.address || null;
  if (s.addressEn !== undefined) out.addressEn = s.addressEn || null;
  if (s.geo !== undefined) {
    out.lat = s.geo?.lat ?? null;
    out.lng = s.geo?.lng ?? null;
  }
  if (s.phone !== undefined) {
    const phone = s.phone ? normalizePhone(s.phone) : null;
    if (s.phone && !phone) fail("VALIDATION", { fields: ["salon.phone"] });
    out.phone = phone;
  }
  if (s.instagram !== undefined) out.instagram = instagramName(s.instagram);
  if (s.timezone) out.timezone = s.timezone;
  if (s.defaultLang) out.defaultLang = s.defaultLang;
  return out;
}

settingsRoutes.get("/settings", async (c) => c.json(await settingsDto(c.var.ctx, c.var.ctx.tenant)));

settingsRoutes.patch("/settings", async (c) => {
  const ctx = c.var.ctx;
  const body = await readJson(c, settingsPatchSchema);
  await patchTenant(ctx.db, ctx.tenant.id, tenantPatch(body), body.rules ?? {});
  const fresh = await getTenant(ctx.db, ctx.tenant.id);
  if (!fresh) fail("NOT_FOUND");
  return c.json(await settingsDto(ctx, fresh));
});
