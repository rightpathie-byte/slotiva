// S-ADM-NEW: what is still missing for a manual booking. The main button names it and scrolls there, so it is never
// just grey without a reason.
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
