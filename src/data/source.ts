// DataSource (06-architecture §5): the rest of the code reads catalog, busy time, schedule and stats through it
// and does not know whether it runs in production or demo.
// - ProductionSource: D1 only.
// - DemoSource: D1 + preset catalog (until the first edit) + synthetic bookings + demo_overrides.
import { and, eq } from "drizzle-orm";
import { occupiesTime } from "../core/slots";
import { generateDemoBookings, type SyntheticBooking } from "../core/demo/synthetic";
import { addDays, localDate, weekday } from "../core/time";
import type { Db } from "../db/client";
import { busyBookings, scheduleBookings, statsRows } from "../db/repos/bookings";
import { materializeCatalog, readCatalog } from "../db/repos/catalog";
import { masterRatings } from "../db/repos/reviews";
import { demoOverrides, type Tenant } from "../db/schema";
import { presetCatalog } from "../presets";
import type { BusyInterval, Catalog, MasterRating, ScheduleBooking, StatsInputs, SyntheticClient, TimeWindow } from "./types";

/** Demo: synthetic reviews of this many past days count toward a master's rating. */
const RATING_DAYS = 30;
/** Demo: a made-up client's card also shows the visits booked for this many days ahead. */
const CLIENT_AHEAD_DAYS = 7;
/** Demo: the visitor's own past visits, in days before this week's Monday; the list stays the same all week. */
const HISTORY_DAYS = [3, 17, 31];
/** A day off or a day without a fitting visit: look this many days further back. */
const HISTORY_TRIES = 7;

export interface DataSource {
  /** The salon's catalog (services, masters, working hours, breaks). */
  catalog(tenant: Tenant): Promise<Catalog>;
  /**
   * Call before ANY catalog edit: makes sure the catalog rows exist in D1 (demo copies the preset once, DM-05).
   * Returns true if this call copied it.
   */
  ensureCatalogInDb(tenant: Tenant): Promise<boolean>;
  /** Time-holding bookings of these masters overlapping the window (+ synthetics in demo). Without buffer. */
  busyIntervals(tenant: Tenant, masterIds: readonly string[], window: TimeWindow, now: number): Promise<BusyInterval[]>;
  /** Bookings starting in the window, for the admin / master schedule. */
  bookingsForSchedule(tenant: Tenant, window: TimeWindow, masterId?: string): Promise<ScheduleBooking[]>;
  /** Raw inputs for statistics (stage 7). */
  statsInputs(tenant: Tenant, window: TimeWindow): Promise<StatsInputs>;
  /** Demo: the made-up clients of the last 30 days, the latest visitors first. Production: nobody. */
  syntheticClients(tenant: Tenant): Promise<SyntheticClient[]>;
  /** Demo: past visits shown as the visitor's own («Мої записи» → «Минулі»), the latest first. Production: none. */
  visitorHistory(tenant: Tenant): Promise<SyntheticBooking[]>;
  /** Rating sum and count per master (salon screen). */
  masterRatings(tenant: Tenant, now: number): Promise<MasterRating[]>;
}

export class ProductionSource implements DataSource {
  constructor(protected readonly db: Db) {}

  async catalog(tenant: Tenant): Promise<Catalog> {
    const c = await readCatalog(this.db, tenant.id);
    if (!c) throw new Error("Tenant has no catalog in D1");
    return c;
  }

  async ensureCatalogInDb(_tenant: Tenant): Promise<boolean> {
    return false; // production catalog always lives in D1
  }

  async busyIntervals(tenant: Tenant, masterIds: readonly string[], window: TimeWindow, now: number): Promise<BusyInterval[]> {
    const rows = await busyBookings(this.db, tenant.id, masterIds, window);
    return rows.filter((r) => occupiesTime(r.status, r.holdUntil, now)).map((r) => ({ masterId: r.masterId, startAt: r.startAt, endAt: r.endAt }));
  }

  bookingsForSchedule(tenant: Tenant, window: TimeWindow, masterId?: string): Promise<ScheduleBooking[]> {
    return scheduleBookings(this.db, tenant.id, window, masterId);
  }

  statsInputs(tenant: Tenant, window: TimeWindow): Promise<StatsInputs> {
    return statsRows(this.db, tenant.id, window);
  }

  async syntheticClients(_tenant: Tenant): Promise<SyntheticClient[]> {
    return [];
  }

  async visitorHistory(_tenant: Tenant): Promise<SyntheticBooking[]> {
    return [];
  }

  masterRatings(tenant: Tenant, _now: number): Promise<MasterRating[]> {
    return masterRatings(this.db, tenant.id);
  }
}

export class DemoSource extends ProductionSource {
  /** `now` decides which made-up visits are already over. */
  constructor(
    db: Db,
    private readonly now: number = Date.now(),
  ) {
    super(db);
  }

  override async catalog(tenant: Tenant): Promise<Catalog> {
    if (tenant.catalogMaterialized === 1) return super.catalog(tenant);
    return presetCatalog(tenant.preset, tenant.id); // no D1 reads or writes
  }

  override async ensureCatalogInDb(tenant: Tenant): Promise<boolean> {
    if (tenant.catalogMaterialized === 1) return false;
    const copied = await materializeCatalog(this.db, tenant.id, presetCatalog(tenant.preset, tenant.id));
    tenant.catalogMaterialized = 1; // the row in D1 is 1 now, whoever did the copy
    return copied;
  }

  override async busyIntervals(tenant: Tenant, masterIds: readonly string[], window: TimeWindow, now: number): Promise<BusyInterval[]> {
    const stored = await super.busyIntervals(tenant, masterIds, window, now);
    const wanted = new Set(masterIds);
    const synthetic = (await this.synthetics(tenant, window))
      .filter((s) => wanted.has(s.masterId) && s.startAt < window.to && s.endAt > window.from && occupiesTime(s.status, null, now))
      .map((s) => ({ masterId: s.masterId, startAt: s.startAt, endAt: s.endAt }));
    return [...stored, ...synthetic];
  }

  override async bookingsForSchedule(tenant: Tenant, window: TimeWindow, masterId?: string): Promise<ScheduleBooking[]> {
    const stored = await super.bookingsForSchedule(tenant, window, masterId);
    const synthetic = (await this.synthetics(tenant, window))
      .filter((s) => s.startAt >= window.from && s.startAt < window.to && (!masterId || s.masterId === masterId))
      .map(
        (s): ScheduleBooking => ({
          id: s.id,
          synthetic: true,
          masterId: s.masterId,
          clientId: s.clientId,
          clientName: s.clientName,
          clientPhone: null,
          startAt: s.startAt,
          endAt: s.endAt,
          status: s.status,
          source: s.source,
          totalMinor: s.totalMinor,
          prepayMinor: 0,
          version: 1,
          items: s.services.map((x) => ({ serviceId: x.id, nameUk: x.name.uk, nameEn: x.name.en, priceMinor: x.priceMinor, durationMin: x.durationMin })),
        }),
      );
    return [...stored, ...synthetic].sort((a, b) => a.startAt - b.startAt);
  }

  override async statsInputs(tenant: Tenant, window: TimeWindow): Promise<StatsInputs> {
    const stored = await super.statsInputs(tenant, window);
    const synthetic = (await this.synthetics(tenant, window)).filter((s) => s.startAt >= window.from && s.startAt < window.to);
    return {
      bookings: [
        ...stored.bookings,
        ...synthetic.map((s) => ({
          id: s.id,
          synthetic: true,
          masterId: s.masterId,
          clientId: s.clientId,
          startAt: s.startAt,
          endAt: s.endAt,
          status: s.status,
          holdUntil: null,
          source: s.source,
          totalMinor: s.totalMinor,
          paidMinor: 0,
          services: s.services.map((x) => ({ id: x.id, name: x.name })),
        })),
      ],
      reviews: [
        ...stored.reviews,
        ...synthetic.flatMap((s) => (s.review ? [{ masterId: s.masterId, rating: s.review.rating, createdAt: s.review.createdAt }] : [])),
      ],
    };
  }

  override async masterRatings(tenant: Tenant, now: number): Promise<MasterRating[]> {
    const stored = await super.masterRatings(tenant, now);
    const byMaster = new Map(stored.map((r) => [r.masterId, { ...r }]));
    const window = { from: now - RATING_DAYS * 24 * 3_600_000, to: now };
    for (const s of await this.synthetics(tenant, window)) {
      if (!s.review) continue;
      const r = byMaster.get(s.masterId) ?? { masterId: s.masterId, sum: 0, count: 0 };
      r.sum += s.review.rating;
      r.count += 1;
      byMaster.set(s.masterId, r);
    }
    return [...byMaster.values()];
  }

  override async syntheticClients(tenant: Tenant): Promise<SyntheticClient[]> {
    const day = 24 * 3_600_000;
    const window = { from: this.now - RATING_DAYS * day, to: this.now + CLIENT_AHEAD_DAYS * day };
    const byId = new Map<string, SyntheticClient>();
    for (const s of await this.synthetics(tenant, window)) {
      const c = byId.get(s.clientId) ?? { id: s.clientId, name: s.clientName, visits: 0, noShows: 0, spentMinor: 0, bookings: [], reviews: [] };
      byId.set(s.clientId, c);
      if (s.status === "completed") {
        c.visits++;
        c.spentMinor += s.totalMinor;
      }
      if (s.status === "no_show") c.noShows++;
      c.bookings.unshift({ id: s.id, startAt: s.startAt, status: s.status, masterId: s.masterId, totalMinor: s.totalMinor, services: s.services.map((x) => x.name) });
      if (s.review) c.reviews.unshift({ id: s.id, rating: s.review.rating, createdAt: s.review.createdAt, masterId: s.masterId });
    }
    const last = (c: SyntheticClient) => Math.max(...c.bookings.map((b) => (b.startAt <= this.now ? b.startAt : 0)));
    for (const c of byId.values()) c.bookings.sort((a, b) => b.startAt - a.startAt);
    return [...byId.values()].sort((a, b) => last(b) - last(a));
  }

  /** Borrowed from the made-up diary, one day at a time: no D1 reads or writes, and little CPU. */
  override async visitorHistory(tenant: Tenant): Promise<SyntheticBooking[]> {
    const today = localDate(this.now, tenant.timezone);
    const monday = addDays(today, -weekday(today));
    const out: SyntheticBooking[] = [];
    for (const back of HISTORY_DAYS) {
      for (let i = 0; i < HISTORY_TRIES; i++) {
        const date = addDays(monday, -back - i);
        const day = generateDemoBookings({ preset: tenant.preset, tenantId: tenant.id, seed: tenant.seed, tz: tenant.timezone, fromDate: date, toDate: date, now: this.now });
        const visit = day.find((b) => b.status === "completed" && !out.some((x) => x.services[0]?.id === b.services[0]?.id));
        if (!visit) continue;
        out.push(visit);
        break;
      }
    }
    return out;
  }

  /** Synthetic bookings of the window's local days with the admin's overrides ("no-show", "cancel") applied. */
  private async synthetics(tenant: Tenant, window: TimeWindow): Promise<SyntheticBooking[]> {
    const list = generateDemoBookings({
      preset: tenant.preset,
      tenantId: tenant.id,
      seed: tenant.seed,
      tz: tenant.timezone,
      fromDate: localDate(window.from, tenant.timezone),
      toDate: localDate(window.to - 1, tenant.timezone),
      now: this.now,
    });
    if (list.length === 0) return list; // nothing to override: skip the D1 read
    const overrides = await this.db
      .select({ syntheticId: demoOverrides.syntheticId, status: demoOverrides.status })
      .from(demoOverrides)
      .where(and(eq(demoOverrides.tenantId, tenant.id)))
      .all();
    const statusOf = new Map(overrides.map((o) => [o.syntheticId, o.status]));
    return list.map((s) => {
      const status = statusOf.get(s.id);
      return status ? { ...s, status, review: status === "completed" ? s.review : undefined } : s;
    });
  }
}

/** The source for the tenant's mode. */
export function dataSourceFor(db: Db, tenant: Pick<Tenant, "mode">, now: number): DataSource {
  return tenant.mode === "demo" ? new DemoSource(db, now) : new ProductionSource(db);
}
