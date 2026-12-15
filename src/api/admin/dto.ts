// Catalog and booking rows → admin / master DTOs (shared/types.ts).
import type { AdminBookingDto, AdminMasterDto, DayRangeDto, TimeOffDto } from "../../../shared/types";
import type { CatalogDayRange, CatalogMaster, ScheduleBooking } from "../../data/types";
import type { TimeOffRow } from "../../db/repos/catalog";
import type { Booking, BookingItem } from "../../db/schema";

export function adminBookingDto(b: ScheduleBooking): AdminBookingDto {
  return {
    id: b.id,
    synthetic: b.synthetic,
    masterId: b.masterId,
    clientId: b.clientId,
    clientName: b.clientName,
    clientPhone: b.clientPhone,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    source: b.source,
    totalMinor: b.totalMinor,
    prepayMinor: b.prepayMinor,
    version: b.version,
    items: b.items.map((i) => ({ serviceId: i.serviceId, name: { uk: i.nameUk, en: i.nameEn }, priceMinor: i.priceMinor, durationMin: i.durationMin })),
  };
}

/** A stored booking with its items and client → the schedule DTO. */
export function bookingRowDto(b: Booking, items: readonly BookingItem[], client: { name: string; phone: string | null } | null): AdminBookingDto {
  return adminBookingDto({
    id: b.id,
    synthetic: false,
    masterId: b.masterId,
    clientId: b.clientId,
    clientName: client?.name ?? "",
    clientPhone: client?.phone ?? null,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    source: b.source,
    totalMinor: b.totalMinor,
    prepayMinor: b.prepayMinor,
    version: b.version,
    items: items.map((i) => ({ serviceId: i.serviceId, nameUk: i.nameUk, nameEn: i.nameEn, priceMinor: i.priceMinor, durationMin: i.durationMin })),
  });
}

export function adminMasterDto(m: CatalogMaster): AdminMasterDto {
  return {
    id: m.id,
    name: m.name,
    title: { uk: m.titleUk, en: m.titleEn },
    photo: m.photo,
    serviceIds: m.serviceIds,
    sort: m.sort,
    visible: m.visible,
  };
}

export function dayRangeDto(r: CatalogDayRange): DayRangeDto {
  return { masterId: r.masterId, weekday: r.weekday, startMin: r.startMin, endMin: r.endMin };
}

export function timeOffDto(r: TimeOffRow): TimeOffDto {
  return { id: r.id, masterId: r.masterId, startAt: r.startAt, endAt: r.endAt, kind: r.kind, note: r.note };
}
