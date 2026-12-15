// Everything a message about a visit needs, for several bookings across salons, in two queries.
import { and, eq } from "drizzle-orm";
import { inIds } from "../db/batch";
import type { Db } from "../db/client";
import { bookingItems, bookings, clients, masters, reviews, tenants, users, type Booking, type BookingItem, type Tenant, type User } from "../db/schema";
import { presetCatalog } from "../presets";

export interface Visit {
  booking: Booking;
  tenant: Tenant;
  items: BookingItem[];
  masterName: string;
  /** The client's Telegram user; null = booked by phone. */
  user: User | null;
  reviewed: boolean;
}

export async function loadVisits(db: Db, bookingIds: readonly string[]): Promise<Map<string, Visit>> {
  const out = new Map<string, Visit>();
  if (bookingIds.length === 0) return out;
  // Not db.batch: D1 returns batch rows as objects, where equal column names of joined tables collide.
  const [rows, items] = await Promise.all([
    db
      .select({ booking: bookings, tenant: tenants, user: users, masterName: masters.name, reviewId: reviews.id })
      .from(bookings)
      .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .leftJoin(users, eq(users.tgId, clients.tgId))
      .leftJoin(masters, and(eq(masters.id, bookings.masterId), eq(masters.tenantId, bookings.tenantId)))
      .leftJoin(reviews, eq(reviews.bookingId, bookings.id))
      .where(inIds(bookings.id, bookingIds))
      .all(),
    db.select().from(bookingItems).where(inIds(bookingItems.bookingId, bookingIds)).orderBy(bookingItems.position).all(),
  ]);
  for (const r of rows) {
    // Demo before the first catalog edit: the masters live in the preset, not in D1.
    const masterName = r.masterName ?? presetCatalog(r.tenant.preset, r.tenant.id).masters.find((m) => m.id === r.booking.masterId)?.name ?? "";
    out.set(r.booking.id, { booking: r.booking, tenant: r.tenant, items: items.filter((i) => i.bookingId === r.booking.id), masterName, user: r.user, reviewed: r.reviewId !== null });
  }
  return out;
}
