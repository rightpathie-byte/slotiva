// The salon catalog as the rest of the code sees it — the same shape whether it comes from D1 or from a preset.
import type { BookingSource, BookingStatus, Localized, ServicePaymentMode } from "../../shared/types";
import { byId } from "../core/ids";

export interface CatalogLocation {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
}

export interface CatalogCategory {
  id: string;
  nameUk: string;
  nameEn: string;
  icon: string;
  sort: number;
}

export interface CatalogService {
  id: string;
  categoryId: string;
  nameUk: string;
  nameEn: string;
  priceMinor: number;
  durationMin: number;
  paymentMode: ServicePaymentMode;
  icon: string;
  visible: boolean;
  sort: number;
}

export interface CatalogMaster {
  id: string;
  locationId: string;
  name: string;
  titleUk: string;
  titleEn: string;
  photo: string | null;
  sort: number;
  visible: boolean;
  serviceIds: string[];
}

/** One working-hours or break row: minutes from local midnight, weekday 0 = Monday. */
export interface CatalogDayRange {
  id: string;
  masterId: string;
  weekday: number;
  startMin: number;
  endMin: number;
}

/** Not-deleted items only, sorted by `sort`. Hidden (visible = false) items are included: admin screens need them. */
export interface Catalog {
  location: CatalogLocation;
  categories: CatalogCategory[];
  services: CatalogService[];
  masters: CatalogMaster[];
  /** Deleted masters: only their names, for old bookings. */
  former: { id: string; name: string }[];
  hours: CatalogDayRange[];
  breaks: CatalogDayRange[];
}

/** A master's name, deleted masters included ("" if unknown). */
export function masterNameOf(c: Catalog, masterId: string): string {
  return (c.masters.find((m) => m.id === masterId) ?? c.former.find((m) => m.id === masterId))?.name ?? "";
}

/** Sorts a catalog the one canonical way, so D1 and preset catalogs compare equal. */
export function normalizeCatalog(c: Catalog): Catalog {
  const masterOrder = new Map(c.masters.map((m) => [m.id, m.sort]));
  const serviceOrder = new Map(c.services.map((s) => [s.id, s.sort]));
  const bySort = <T extends { sort: number; id: string }>(a: T, b: T) => a.sort - b.sort || byId(a, b);
  const byDay = (a: CatalogDayRange, b: CatalogDayRange) =>
    (masterOrder.get(a.masterId) ?? 0) - (masterOrder.get(b.masterId) ?? 0) || a.weekday - b.weekday || a.startMin - b.startMin;
  return {
    location: c.location,
    categories: [...c.categories].sort(bySort),
    services: [...c.services].sort(bySort),
    masters: [...c.masters].sort(bySort).map((m) => ({
      ...m,
      serviceIds: m.serviceIds.filter((id) => serviceOrder.has(id)).sort((a, b) => (serviceOrder.get(a) ?? 0) - (serviceOrder.get(b) ?? 0)),
    })),
    former: c.former,
    hours: [...c.hours].sort(byDay),
    breaks: [...c.breaks].sort(byDay),
  };
}

// ── Bookings as DataSource returns them ──────────────────────────────────────

export interface TimeWindow {
  /** UTC ms, inclusive. */
  from: number;
  /** UTC ms, exclusive. */
  to: number;
}

export interface BusyInterval {
  masterId: string;
  startAt: number;
  endAt: number;
}

export interface ScheduleItem {
  serviceId: string;
  nameUk: string;
  nameEn: string;
  priceMinor: number;
  durationMin: number;
}

export interface ScheduleBooking {
  id: string;
  /** Demo: generated, not stored (id "syn_…"). */
  synthetic: boolean;
  masterId: string;
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  source: BookingSource;
  totalMinor: number;
  prepayMinor: number;
  version: number;
  items: ScheduleItem[];
}

export interface StatsBooking {
  id: string;
  synthetic: boolean;
  masterId: string;
  clientId: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  holdUntil: number | null;
  source: BookingSource;
  totalMinor: number;
  /** Paid online minus refunds. */
  paidMinor: number;
  services: readonly { readonly id: string; readonly name: Localized }[];
}

export interface StatsReview {
  masterId: string;
  rating: number;
  createdAt: number;
}

export interface StatsInputs {
  bookings: StatsBooking[];
  reviews: StatsReview[];
}

/** Demo: a made-up client with their visits, newest first. */
export interface SyntheticClient {
  id: string;
  name: string;
  visits: number;
  noShows: number;
  spentMinor: number;
  bookings: { id: string; startAt: number; status: BookingStatus; masterId: string; totalMinor: number; services: Localized[] }[];
  reviews: { id: string; rating: number; createdAt: number; masterId: string }[];
}

export interface MasterRating {
  masterId: string;
  sum: number;
  count: number;
}
