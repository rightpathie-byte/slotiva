// Client reviews (C-10): one per booking.
import { and, eq, isNull, sql } from "drizzle-orm";
import { newId } from "../../core/ids";
import { inIds } from "../batch";
import type { Db } from "../client";
import { reviews } from "../schema";

export interface NewReview {
  bookingId: string;
  masterId: string;
  clientId: string;
  rating: number;
  comment: string | null;
}

/** Inserts the review; a second one for the same booking is ignored. true = this call created it. */
export async function addReview(db: Db, tenantId: string, r: NewReview, now: number): Promise<boolean> {
  const row = await db
    .insert(reviews)
    .values({ id: newId(), tenantId, ...r, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: reviews.id })
    .get();
  return row !== undefined;
}

/** The comment sent to the bot after the rating (F-C6). The rating, or null if there is nothing to comment on. */
export async function addReviewComment(db: Db, tenantId: string, bookingId: string, comment: string): Promise<number | null> {
  const row = await db
    .update(reviews)
    .set({ comment })
    .where(and(eq(reviews.tenantId, tenantId), eq(reviews.bookingId, bookingId), isNull(reviews.comment)))
    .returning({ rating: reviews.rating })
    .get();
  return row?.rating ?? null;
}

/** Which of these bookings already have a review. */
export async function reviewedBookingIds(db: Db, tenantId: string, bookingIds: readonly string[]): Promise<Set<string>> {
  if (bookingIds.length === 0) return new Set();
  const rows = await db
    .select({ bookingId: reviews.bookingId })
    .from(reviews)
    .where(and(eq(reviews.tenantId, tenantId), inIds(reviews.bookingId, bookingIds)))
    .all();
  return new Set(rows.map((r) => r.bookingId));
}

/** Average rating and count per master, from stored reviews. */
export async function masterRatings(db: Db, tenantId: string): Promise<{ masterId: string; sum: number; count: number }[]> {
  return db
    .select({ masterId: reviews.masterId, sum: sql<number>`sum(${reviews.rating})`, count: sql<number>`count(*)` })
    .from(reviews)
    .where(eq(reviews.tenantId, tenantId))
    .groupBy(reviews.masterId)
    .all();
}
