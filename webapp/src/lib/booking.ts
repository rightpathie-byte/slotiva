// Small pure helpers over the salon catalog for the booking screens.
import type { BookingDto, Lang, SalonDto, ServiceDto } from "../../../shared/types";

export type SalonMaster = SalonDto["masters"][number];

export function pickServices(salon: SalonDto, ids: readonly string[]): ServiceDto[] {
  return ids.map((id) => salon.services.find((s) => s.id === id)).filter((s): s is ServiceDto => !!s);
}

/** A draft or a past visit may name services the salon has removed or hidden since: only those it still has, in the same order. */
export const knownServices = (salon: { services: readonly { id: string }[] }, ids: readonly string[]): string[] => ids.filter((id) => salon.services.some((s) => s.id === id));

export function totals(services: readonly ServiceDto[]): { minutes: number; priceMinor: number } {
  return services.reduce((a, s) => ({ minutes: a.minutes + s.durationMin, priceMinor: a.priceMinor + s.priceMinor }), { minutes: 0, priceMinor: 0 });
}

/** Masters who do ALL the selected services (C-03), in list order. */
export function mastersFor(salon: SalonDto, serviceIds: readonly string[]): SalonMaster[] {
  return salon.masters.filter((m) => serviceIds.every((id) => m.serviceIds.includes(id))).sort((a, b) => a.sort - b.sort);
}

/** The master to show: «any» with a single possible master is that master. Null = really anyone. */
export function shownMaster(salon: SalonDto, serviceIds: readonly string[], choice: string): SalonMaster | null {
  if (choice !== "any") return salon.masters.find((m) => m.id === choice) ?? null;
  const fit = mastersFor(salon, serviceIds);
  return fit.length === 1 ? (fit[0] ?? null) : null;
}

/** Salon rating = average over all reviews of all masters. */
export function salonRating(salon: SalonDto): { avg: number; count: number } | null {
  let sum = 0;
  let count = 0;
  for (const m of salon.masters) {
    if (!m.rating) continue;
    sum += m.rating.avg * m.rating.count;
    count += m.rating.count;
  }
  return count ? { avg: sum / count, count } : null;
}

/** «Манікюр класичний, Зняття покриття» — names of the booking's services. */
export function servicesShort(names: readonly string[]): string {
  return names.join(", ");
}

export function bookingServices(b: BookingDto, lang: Lang): string {
  return servicesShort(b.items.map((i) => i.name[lang]));
}

/** Google Maps link for «Маршрут» (C-06). */
export function mapsUrl(salon: Pick<SalonDto, "address" | "lat" | "lng">): string | null {
  if (salon.lat !== null && salon.lng !== null) return `https://www.google.com/maps/dir/?api=1&destination=${salon.lat},${salon.lng}`;
  if (salon.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(salon.address.uk)}`;
  return null;
}

/** Cheapest service per category, for «від N грн» on the home tiles. */
export function minPriceByCategory(salon: SalonDto): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of salon.services) {
    const cur = out.get(s.categoryId);
    if (cur === undefined || s.priceMinor < cur) out.set(s.categoryId, s.priceMinor);
  }
  return out;
}

/**
 * Draft for «Записатися знову» (C-11) and reschedule (C-09): the booking's services that are still offered and
 * its master (or «any» if the master is gone). Hidden services are kept for a reschedule — the time stays the same.
 */
export function draftFromBooking(b: BookingDto, salon: SalonDto, mode: "rebook" | "reschedule"): { services: string[]; master: string } {
  const ids = b.items.map((i) => i.serviceId);
  const services = mode === "reschedule" ? ids : knownServices(salon, ids);
  const master = salon.masters.some((m) => m.id === b.masterId) ? b.masterId : "any";
  return { services, master };
}

/** Demo: a past visit that was made up for the visitor (its id comes from core/demo/synthetic.ts). */
export const isMadeUp = (b: Pick<BookingDto, "id">): boolean => b.id.startsWith("syn_");

/** Upcoming booking the client may still move or cancel for free (RU-05: not after the deadline). */
export function beforeDeadline(b: Pick<BookingDto, "cancelDeadlineAt">, now = Date.now()): boolean {
  return now < b.cancelDeadlineAt;
}

/** Before the deadline, and not while the payment is open. */
export const canMove = (b: Pick<BookingDto, "cancelDeadlineAt" | "status">, now = Date.now()): boolean => beforeDeadline(b, now) && b.status !== "pending_payment";

// ---------- Optimistic list changes (cancel, reschedule, review) ----------

export const withoutBooking = (list: BookingDto[], id: string): BookingDto[] => list.filter((b) => b.id !== id);

export const movedBooking = (list: BookingDto[], id: string, startAt: number, durationMs: number): BookingDto[] =>
  list.map((b) => (b.id === id ? { ...b, startAt, endAt: startAt + durationMs } : b)).sort((a, b) => a.startAt - b.startAt);

export const reviewedBooking = (list: BookingDto[], id: string): BookingDto[] => list.map((b) => (b.id === id ? { ...b, reviewed: true } : b));

/** E9: is there a new price to tell about? null / 0 = the price is not known yet, or the draft is already cleared. */
export function priceChanged(before: number | null, now: number | null): boolean {
  return !!before && !!now && before !== now;
}
