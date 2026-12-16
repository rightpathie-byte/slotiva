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
  /** A visit to several masters: its other confirmed bookings. */
  others: { booking: Booking; items: BookingItem[]; masterName: string }[];
}

/** Confirmed bookings of these visits to several masters. */
function loadGroups(db: Db, groupIds: readonly string[]) {
  const ours = and(inIds(bookings.groupId, groupIds), eq(bookings.status, "confirmed"));
  return Promise.all([
    db
      .select({ booking: bookings, masterName: masters.name })
      .from(bookings)
      .leftJoin(masters, and(eq(masters.id, bookings.masterId), eq(masters.tenantId, bookings.tenantId)))
      .where(ours)
      .orderBy(bookings.startAt)
      .all(),
    db
      .select({ i: bookingItems })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(ours)
      .orderBy(bookingItems.position)
      .all()
      .then((list) => list.map((x) => x.i)),
  ]);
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
  // Demo before the first catalog edit: the masters live in the preset, not in D1.
  const nameOf = (b: Booking, name: string | null, tenant: Tenant) => name ?? presetCatalog(tenant.preset, tenant.id).masters.find((m) => m.id === b.masterId)?.name ?? "";
  const groups = [...new Set(rows.flatMap((r) => r.booking.groupId ?? []))];
  const [group, groupItems] = groups.length === 0 ? [[], []] : await loadGroups(db, groups);
  for (const r of rows) {
    const masterName = nameOf(r.booking, r.masterName, r.tenant);
    const others = group
      .filter((g) => g.booking.groupId === r.booking.groupId && g.booking.id !== r.booking.id)
      .map((g) => ({ booking: g.booking, items: groupItems.filter((i) => i.bookingId === g.booking.id), masterName: nameOf(g.booking, g.masterName, r.tenant) }));
    out.set(r.booking.id, { booking: r.booking, tenant: r.tenant, items: items.filter((i) => i.bookingId === r.booking.id), masterName, user: r.user, reviewed: r.reviewId !== null, others });
  }
  return out;
}
