// DB rows → API DTOs (shared/types.ts).
import { parseContactLinks } from "../bot/keyboards";
import type { BookingDto, MeDto, SalonDto } from "../../shared/types";
import type { SyntheticBooking } from "../core/demo/synthetic";
import { icsToken } from "../core/ics";
import { mustPrepay } from "../core/rules";
import { masterNameOf, type Catalog, type MasterRating } from "../data/types";
import type { Booking, BookingItem, Client } from "../db/schema";
import type { Env } from "../env";
import { getPreset } from "../presets";
import type { ApiCtx } from "./context";

export async function icsUrl(env: Pick<Env, "LINK_SECRET" | "PUBLIC_URL">, bookingId: string): Promise<string | null> {
  if (!env.LINK_SECRET) return null;
  const base = env.PUBLIC_URL.replace(/\/+$/, "");
  return `${base}/ics/${encodeURIComponent(bookingId)}?t=${await icsToken(env.LINK_SECRET, bookingId)}`;
}

export function bookingDto(b: Booking, items: readonly BookingItem[], catalog: Catalog, extra: { reviewed: boolean; icsUrl: string | null }): BookingDto {
  return {
    id: b.id,
    groupId: b.groupId,
    status: b.status,
    masterId: b.masterId,
    masterName: masterNameOf(catalog, b.masterId),
    startAt: b.startAt,
    endAt: b.endAt,
    items: items.map((i) => ({ serviceId: i.serviceId, name: { uk: i.nameUk, en: i.nameEn }, priceMinor: i.priceMinor, durationMin: i.durationMin })),
    totalMinor: b.totalMinor,
    prepayMinor: b.prepayMinor,
    paymentMode: b.paymentMode,
    cancelDeadlineAt: b.cancelDeadlineAt,
    holdUntil: b.holdUntil,
    lateCancel: b.lateCancel,
    reviewed: extra.reviewed,
    icsUrl: extra.icsUrl,
  };
}

/** Demo: a made-up past visit as the visitor's own. Already rated: there is no row in D1 to attach a review to. */
export function historyDto(b: SyntheticBooking, catalog: Catalog): BookingDto {
  return {
    id: b.id,
    groupId: null,
    status: b.status,
    masterId: b.masterId,
    masterName: masterNameOf(catalog, b.masterId),
    startAt: b.startAt,
    endAt: b.endAt,
    items: b.services.map((s) => ({ serviceId: s.id, name: s.name, priceMinor: s.priceMinor, durationMin: s.durationMin })),
    totalMinor: b.totalMinor,
    prepayMinor: 0,
    paymentMode: "onsite",
    cancelDeadlineAt: b.startAt,
    holdUntil: null,
    lateCancel: false,
    reviewed: true,
    icsUrl: null,
  };
}

export function meDto(ctx: ApiCtx, client: Client | null, contactLinks = "[]"): MeDto {
  const { user, tenant, roles, settings } = ctx;
  return {
    tgId: user.tgId,
    firstName: user.firstName,
    lang: user.lang,
    hasPhone: Boolean(user.phone),
    phone: user.phone ?? null,
    blocked: client?.blocked ?? false,
    clientName: client?.name ?? null,
    mustPrepay: client ? mustPrepay(client, settings.prepayThreshold) : false,
    roles: { client: true, admin: roles.admin, masterId: roles.masterId },
    mode: tenant.mode,
    salon: { name: tenant.name, preset: tenant.preset, theme: tenant.theme },
    devLinks: tenant.mode === "demo" ? parseContactLinks(contactLinks) : [],
  };
}

/** Client-facing salon: visible services and masters only, categories that have at least one visible service. */
export function salonDto(ctx: ApiCtx, catalog: Catalog, ratings: readonly MasterRating[]): SalonDto {
  const { tenant, settings } = ctx;
  const services = catalog.services.filter((s) => s.visible);
  const withServices = new Set(services.map((s) => s.categoryId));
  const rating = new Map(ratings.map((r) => [r.masterId, r]));
  return {
    name: tenant.name,
    tagline: { uk: tenant.taglineUk, en: tenant.taglineEn },
    description: { uk: tenant.descriptionUk, en: tenant.descriptionEn },
    address: tenant.address === null ? null : { uk: tenant.address, en: tenant.addressEn ?? tenant.address },
    lat: tenant.lat,
    lng: tenant.lng,
    phone: tenant.phone,
    instagram: tenant.instagram,
    cover: tenant.cover ? `/media/tg/${tenant.cover.slice(3)}` : (getPreset(tenant.preset).cover ?? null),
    timezone: tenant.timezone,
    theme: tenant.theme,
    rules: {
      horizonDays: settings.horizonDays,
      cancelDeadlineH: settings.cancelDeadlineH,
      paymentMode: settings.payment.mode,
      prepayType: settings.payment.prepayType,
      prepayValue: settings.payment.prepayValue,
    },
    categories: catalog.categories.filter((c) => withServices.has(c.id)).map((c) => ({ id: c.id, name: { uk: c.nameUk, en: c.nameEn }, icon: c.icon, sort: c.sort })),
    services: services.map((s) => ({
      id: s.id,
      categoryId: s.categoryId,
      name: { uk: s.nameUk, en: s.nameEn },
      priceMinor: s.priceMinor,
      durationMin: s.durationMin,
      paymentMode: s.paymentMode,
      icon: s.icon,
      sort: s.sort,
    })),
    masters: catalog.masters
      .filter((m) => m.visible)
      .map((m) => {
        const r = rating.get(m.id);
        return {
          id: m.id,
          name: m.name,
          title: { uk: m.titleUk, en: m.titleEn },
          photo: m.photo,
          serviceIds: m.serviceIds.filter((id) => services.some((s) => s.id === id)),
          sort: m.sort,
          rating: r && r.count > 0 ? { avg: Math.round((r.sum / r.count) * 10) / 10, count: r.count } : null,
        };
      }),
  };
}
