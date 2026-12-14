// Deterministic demo bookings ("other people's" visits, history, reviews) — 06-architecture §5.
// Stage 2: the signature and types only, so DemoSource is wired once. The generator itself lands in stage 10.
import type { BookingSource, BookingStatus, PresetId } from "../../../shared/types";

export interface SyntheticBooking {
  /** "syn_<date>_<n>" — stable for the same (seed, date, preset). */
  id: string;
  masterId: string;
  clientId: string;
  clientName: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  source: BookingSource;
  totalMinor: number;
  serviceIds: string[];
  serviceNames: { uk: string; en: string }[];
  review?: { rating: number; createdAt: number };
}

export interface SyntheticRequest {
  preset: PresetId;
  tenantId: string;
  seed: number;
  tz: string;
  /** Local dates, inclusive. */
  fromDate: string;
  toDate: string;
}

/** Same input → same output. Stage 2: no synthetics yet. */
export function generateDemoBookings(_req: SyntheticRequest): SyntheticBooking[] {
  return [];
}
