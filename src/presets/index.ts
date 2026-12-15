// Niche presets: lookup + conversion of a preset into a tenant's catalog with deterministic ids.
import type { PresetId } from "../../shared/types";
import { presetItemId } from "../core/ids";
import { uah } from "../core/money";
import { hm } from "../core/time";
import { normalizeCatalog, type Catalog, type CatalogDayRange } from "../data/types";
import { barbershop } from "./barbershop";
import { clinic } from "./clinic";
import { salon } from "./salon";
import { sto } from "./sto";
import type { Preset, WeekPlan } from "./types";

export type { Preset } from "./types";

export const PRESET_LIST: readonly Preset[] = [salon, barbershop, sto, clinic];

/** Salon (beauty) is the default niche. */
export const DEFAULT_PRESET: PresetId = "salon";

export function getPreset(id: PresetId): Preset {
  const p = PRESET_LIST.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown preset: ${id}`);
  return p;
}

export function masterPhotoPath(preset: PresetId, masterKey: string): string {
  return `/media/${preset}/${masterKey}.webp`;
}

function dayRanges(tenantId: string, kind: "wh" | "br", masterKey: string, masterId: string, week: WeekPlan): CatalogDayRange[] {
  const out: CatalogDayRange[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const ranges = week[weekday as keyof WeekPlan] ?? [];
    ranges.forEach(([start, end], i) => {
      out.push({ id: presetItemId(tenantId, kind, `${masterKey}:${weekday}:${i}`), masterId, weekday, startMin: hm(start), endMin: hm(end) });
    });
  }
  return out;
}

/**
 * The preset as tenant `tenantId`'s catalog. Pure and deterministic: the same ids every time,
 * so DemoSource can serve it from code and later copy exactly these rows to D1 (06-architecture §5).
 */
export function presetCatalog(presetId: PresetId, tenantId: string): Catalog {
  const p = getPreset(presetId);
  const id = (kind: Parameters<typeof presetItemId>[1], key: string) => presetItemId(tenantId, kind, key);
  const locationId = id("loc", "main");
  const masters = p.masters.map((m, i) => ({
    id: id("m", m.key),
    locationId,
    name: m.name,
    titleUk: m.title.uk,
    titleEn: m.title.en,
    photo: masterPhotoPath(p.id, m.key),
    sort: i,
    visible: true,
    serviceIds: m.services.map((s) => id("svc", s)),
  }));
  return normalizeCatalog({
    location: { id: locationId, name: p.name, address: p.address.uk, lat: p.lat, lng: p.lng },
    categories: p.categories.map((c, i) => ({ id: id("cat", c.key), nameUk: c.name.uk, nameEn: c.name.en, icon: c.icon, sort: i })),
    services: p.services.map((s, i) => ({
      id: id("svc", s.key),
      categoryId: id("cat", s.category),
      nameUk: s.name.uk,
      nameEn: s.name.en,
      priceMinor: uah(s.priceUah),
      durationMin: s.durationMin,
      paymentMode: s.paymentMode ?? "inherit",
      icon: s.icon,
      visible: true,
      sort: i,
    })),
    masters,
    former: [],
    hours: p.masters.flatMap((m) => dayRanges(tenantId, "wh", m.key, id("m", m.key), m.hours)),
    breaks: p.masters.flatMap((m) => dayRanges(tenantId, "br", m.key, id("m", m.key), m.breaks)),
  });
}

/** Tenant card fields that come from the preset (name, texts, address, theme). */
export function presetTenantFields(presetId: PresetId) {
  const p = getPreset(presetId);
  return {
    preset: p.id,
    theme: p.theme,
    name: p.name,
    taglineUk: p.tagline.uk,
    taglineEn: p.tagline.en,
    descriptionUk: p.description.uk,
    descriptionEn: p.description.en,
    address: p.address.uk,
    addressEn: p.address.en,
    lat: p.lat,
    lng: p.lng,
  };
}
