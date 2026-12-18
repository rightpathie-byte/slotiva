// Production: the one real salon of a deployment, made from a niche preset (scripts/init-tenant.ts, decision 133).
// Services, prices and working hours are a starting point for the owner; whatever is true only for the demo salon
// (description, address, map point, photos of invented masters) is NOT copied.
import { z } from "zod";
import { LANGS, PRESETS, TIMEZONES } from "../../shared/constants";
import { DEFAULT_SETTINGS } from "../../shared/types";
import { newId } from "../core/ids";
import { normalizePhone } from "../core/phone";
import type { Db } from "../db/client";
import { materializeCatalog } from "../db/repos/catalog";
import { addMembership, createTenant, findProductionTenant, patchTenant } from "../db/repos/tenants";
import { getUser, syncUser } from "../db/repos/users";
import type { Tenant } from "../db/schema";
import { presetCatalog } from "../presets";

export const newSalonSchema = z.strictObject({
  preset: z.enum(PRESETS),
  name: z.string().trim().min(1).max(60),
  address: z.string().trim().max(160),
  phone: z.string().trim().refine((p) => p === "" || normalizePhone(p) !== null),
  /** Telegram ids. They get the admin screens and every admin notification. */
  admins: z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).min(1).max(10),
  lang: z.enum(LANGS),
  timezone: z.enum(TIMEZONES),
});
export type NewSalon = z.infer<typeof newSalonSchema>;

/** Shown until the person opens the bot: then the name comes from Telegram (syncUser). */
const ADMIN_NAME = { uk: "Адміністратор", en: "Admin" };

/**
 * Creates the salon, its catalog and its admins. One salon per database: a finished one is never touched
 * (`created: false`). A run that broke halfway is finished by running it again with the same answers.
 */
export async function createSalon(db: Db, input: NewSalon, now: number): Promise<{ created: boolean; tenant: Tenant }> {
  const found = await findProductionTenant(db);
  if (found?.catalogMaterialized === 1) return { created: false, tenant: found };

  const tenant =
    found ??
    (await createTenant(db, newId(), {
      mode: "production",
      ownerTgId: null,
      preset: input.preset,
      timezone: input.timezone,
      defaultLang: input.lang,
      now,
      seed: 0,
      demoDay: null,
      settings: DEFAULT_SETTINGS,
    }));
  const address = input.address || null;
  await patchTenant(db, tenant.id, {
    name: input.name,
    descriptionUk: "",
    descriptionEn: "",
    address,
    addressEn: null,
    lat: null,
    lng: null,
    phone: input.phone ? normalizePhone(input.phone) : null,
  });

  for (const tgId of new Set(input.admins)) {
    await syncUserOnce(db, tgId, input.lang, now);
    await addMembership(db, tenant.id, tgId, "admin");
  }

  // Last: it marks the salon as finished. The preset is the one already stored, also when a broken run is repeated.
  const catalog = presetCatalog(tenant.preset, tenant.id);
  await materializeCatalog(db, tenant.id, {
    ...catalog,
    location: { ...catalog.location, name: input.name, address, lat: null, lng: null },
    masters: catalog.masters.map((m) => ({ ...m, photo: null })),
  });
  return { created: true, tenant: (await findProductionTenant(db)) ?? tenant };
}

/** Never renames a person the bot already knows. */
async function syncUserOnce(db: Db, tgId: number, lang: NewSalon["lang"], now: number): Promise<void> {
  if (await getUser(db, tgId)) return;
  await syncUser(db, { tgId, firstName: ADMIN_NAME[lang], lastName: null, username: null, lang }, null, now);
}
