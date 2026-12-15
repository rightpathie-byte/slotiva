// Demo: the admin's changes to synthetic bookings ("no-show", "cancel") — 06-architecture §5, DM-03.
import { sql } from "drizzle-orm";
import type { BookingStatus } from "../../../shared/types";
import type { Db } from "../client";
import { demoOverrides } from "../schema";

export async function setDemoOverride(db: Db, tenantId: string, syntheticId: string, status: BookingStatus, now: number): Promise<void> {
  await db
    .insert(demoOverrides)
    .values({ tenantId, syntheticId, status, updatedAt: now })
    .onConflictDoUpdate({ target: [demoOverrides.tenantId, demoOverrides.syntheticId], set: { status: sql`excluded.status`, updatedAt: now } });
}
