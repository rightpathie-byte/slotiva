// Telegram users. GLOBAL table (no tenant_id, 06-architecture §6.1): one row per person across all salons,
// so these functions take the user's tgId instead of a tenantId (listed in tests/access.test.ts).
import { count, eq, sql } from "drizzle-orm";
import type { Lang } from "../../../shared/types";
import type { Db } from "../client";
import { botState, users, type User } from "../schema";

export interface TgProfile {
  tgId: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  /** Used only when the row is new; later the user's own choice (PATCH /api/me) wins. */
  lang: Lang;
}

export async function getUser(db: Db, tgId: number): Promise<User | null> {
  return (await db.select().from(users).where(eq(users.tgId, tgId)).get()) ?? null;
}

/**
 * The user row for this Telegram profile. Writes only when the row is missing or the Telegram name changed —
 * every write costs D1 rows (06-architecture §5). `existing` = the row read earlier in the request, if any.
 * `onNew` runs for the one request that really created the row, also when several came at once.
 */
export async function syncUser(db: Db, profile: TgProfile, existing: User | null, now: number, onNew?: () => void): Promise<User> {
  if (!existing) {
    const created = await db
      .insert(users)
      .values({
        tgId: profile.tgId,
        firstName: profile.firstName,
        lastName: profile.lastName,
        username: profile.username,
        lang: profile.lang,
        phone: null,
        botBlocked: false,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ tgId: users.tgId });
    if (created.length) onNew?.();
    return (await getUser(db, profile.tgId)) ?? fallback(profile, now);
  }
  if (existing.firstName !== profile.firstName || existing.lastName !== profile.lastName || existing.username !== profile.username) {
    await db
      .update(users)
      .set({ firstName: profile.firstName, lastName: profile.lastName, username: profile.username })
      .where(eq(users.tgId, profile.tgId));
    return { ...existing, firstName: profile.firstName, lastName: profile.lastName, username: profile.username };
  }
  return existing;
}

function fallback(profile: TgProfile, now: number): User {
  return { ...profile, phone: null, botBlocked: false, createdAt: now };
}

/** Everyone the bot knows, and those first seen since `from`. */
export async function countUsers(db: Db, from: number): Promise<{ total: number; today: number }> {
  const row = await db.select({ total: count(), today: sql<number>`coalesce(sum(${users.createdAt} >= ${from}), 0)` }).from(users).get();
  return { total: row?.total ?? 0, today: Number(row?.today ?? 0) };
}

export async function setUserLang(db: Db, tgId: number, lang: Lang): Promise<void> {
  await db.update(users).set({ lang }).where(eq(users.tgId, tgId));
}

/** E11: Telegram answered 403 (bot blocked) → true; the person wrote to the bot again → false. */
export async function setBotBlocked(db: Db, tgId: number, blocked: boolean): Promise<void> {
  await db.update(users).set({ botBlocked: blocked }).where(eq(users.tgId, tgId));
}

/** The phone from the person's OWN shared contact (the caller checks contact.user_id == from.id). */
export async function setUserPhone(db: Db, tgId: number, phone: string): Promise<void> {
  await db.update(users).set({ phone }).where(eq(users.tgId, tgId));
}

// ---------- what the bot waits for (bot_state) ----------

/** The person's next text message is the comment to their review of `bookingId`. A newer review replaces an older one. */
export async function awaitComment(db: Db, tgId: number, bookingId: string, expiresAt: number): Promise<void> {
  const set = { awaiting: "review_comment" as const, refId: bookingId, expiresAt };
  await db.insert(botState).values({ tgId, ...set }).onConflictDoUpdate({ target: botState.tgId, set });
}

/** Stops waiting. Returns the booking whose comment was awaited, or null (nothing, or too late). */
export async function takeAwaited(db: Db, tgId: number, now: number): Promise<string | null> {
  const row = await db.delete(botState).where(eq(botState.tgId, tgId)).returning().get();
  return row && row.expiresAt > now ? row.refId : null;
}
