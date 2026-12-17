// S-ADM-NEW: what is still missing for a manual booking. The main button names it and scrolls there, so it is never
// just grey without a reason.
import type { AdminMasterDto, SalonDto } from "../../../shared/types";
import { splitServices } from "./visit";

export type BookingStep = "client" | "name" | "phone" | "services" | "master" | "time";

export interface BookingForm {
  hasClient: boolean;
  /** The «new client» form is open. */
  adding: boolean;
  name: string;
  phone: string;
  services: number;
  hasMaster: boolean;
  /** A time is chosen and it fits (no overlap, working hours). */
  timeOk: boolean;
}

export const isPhone = (phone: string) => /^\+?\d{7,15}$/.test(phone.replace(/[\s()-]/g, ""));

export function missingStep(f: BookingForm): BookingStep | null {
  if (!f.hasClient) {
    if (!f.adding) return "client";
    if (!f.name.trim()) return "name";
    if (!isPhone(f.phone)) return "phone";
  }
  if (f.services === 0) return "services";
  if (!f.hasMaster) return "master";
  return f.timeOk ? null : "time";
}

// A visit to several masters (decision 124).

/** One master's part, ready to be booked. */
export interface VisitPart {
  services: string[];
  master: string;
  startAt: number;
  endAt: number;
}

/** The same while the admin is choosing: `date` is the day its times are open on. */
export interface HandPart {
  services: string[];
  master: string;
  date: string;
  startAt: number | null;
}

/**
 * A part for each master, with the first one who can do it. Opened from a free window: its master and time go to the
 * part this master does, if it `fits` there.
 */
export function handParts(
  salon: SalonDto,
  masters: readonly Pick<AdminMasterDto, "id" | "serviceIds">[],
  services: readonly string[],
  date: string,
  preset: { masterId: string | null; startAt: number | null },
  fits: (p: { services: string[]; master: string; startAt: number }) => boolean,
): HandPart[] {
  let used = false;
  return splitServices(salon, services).map((ids) => {
    const able = masters.filter((m) => ids.every((id) => m.serviceIds.includes(id)));
    const own = used ? undefined : able.find((m) => m.id === preset.masterId);
    if (own) used = true;
    const startAt = own && preset.startAt !== null && fits({ services: ids, master: own.id, startAt: preset.startAt }) ? preset.startAt : null;
    return { services: ids, master: (own ?? able[0])?.id ?? "", date, startAt };
  });
}

/** In time order, or null while some part has no time. */
export function chosenParts(list: readonly HandPart[], minutes: (services: readonly string[]) => number): VisitPart[] | null {
  const out: VisitPart[] = [];
  for (const p of list) {
    if (p.startAt === null) return null;
    out.push({ services: p.services, master: p.master, startAt: p.startAt, endAt: p.startAt + minutes(p.services) * 60_000 });
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}
