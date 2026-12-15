// Tenants (salons) and memberships. Every function takes tenantId right after db (AC-10), except the two
// lookups that FIND the tenant of a request (they run before any tenantId is known).
import { and, eq, lt, sql } from "drizzle-orm";
import { DEFAULT_SETTINGS, type Lang, type PresetId, type Role, type SalonSettings, type TenantMode } from "../../../shared/types";
import { presetTenantFields } from "../../presets";
import type { Db } from "../client";
import { memberships, tenants, users, type Tenant } from "../schema";

/** last_active_at is refreshed at most this often: every write costs D1 rows (06-architecture §5). */
export const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export async function getTenant(db: Db, tenantId: string): Promise<Tenant | null> {
  return (await db.select().from(tenants).where(eq(tenants.id, tenantId)).get()) ?? null;
}

/** Tenant resolution (demo): the visitor's own sandbox. No tenantId yet — this call finds it. */
export async function findDemoTenantByOwner(db: Db, ownerTgId: number): Promise<Tenant | null> {
  return (await db.select().from(tenants).where(and(eq(tenants.mode, "demo"), eq(tenants.ownerTgId, ownerTgId))).get()) ?? null;
}

/** Tenant resolution (production): the single salon of this deployment. */
export async function findProductionTenant(db: Db): Promise<Tenant | null> {
  return (await db.select().from(tenants).where(eq(tenants.mode, "production")).limit(1).get()) ?? null;
}

export interface CreateTenantInput {
  mode: TenantMode;
  /** Demo: the visitor. Production: null. */
  ownerTgId: number | null;
  preset: PresetId;
  timezone: string;
  defaultLang: Lang;
  now: number;
  /** Demo: seed of the synthetic bookings. */
  seed: number;
  /** Demo: local date of the last reset (= creation day). */
  demoDay: string | null;
  settings?: SalonSettings;
}

/**
 * Inserts the tenant row only (1 row + indexes). The catalog is NOT written here: in demo it lives in the preset
 * until the first edit; production copies it right after (scripts/init-tenant.ts, stage 12).
 * A concurrent second sandbox for the same visitor is ignored by the unique index; the existing one is returned.
 */
export async function createTenant(db: Db, tenantId: string, input: CreateTenantInput): Promise<Tenant> {
  await db
    .insert(tenants)
    .values({
      id: tenantId,
      mode: input.mode,
      ownerTgId: input.ownerTgId,
      ...presetTenantFields(input.preset),
      phone: null,
      instagram: null,
      timezone: input.timezone,
      defaultLang: input.defaultLang,
      settings: JSON.stringify(input.settings ?? DEFAULT_SETTINGS),
      catalogMaterialized: 0,
      seed: input.seed,
      demoDay: input.demoDay,
      sheetsId: null,
      lastActiveAt: input.now,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  const row = (await getTenant(db, tenantId)) ?? (input.ownerTgId !== null && input.mode === "demo" ? await findDemoTenantByOwner(db, input.ownerTgId) : null);
  if (!row) throw new Error("createTenant: row missing after insert");
  return row;
}

/** Marks the tenant active, at most once per TOUCH_INTERVAL_MS (cheap on D1 writes). */
export async function touchTenant(db: Db, tenantId: string, now: number): Promise<void> {
  await db
    .update(tenants)
    .set({ lastActiveAt: now })
    .where(and(eq(tenants.id, tenantId), lt(tenants.lastActiveAt, now - TOUCH_INTERVAL_MS)));
}

export async function updateTenantSettings(db: Db, tenantId: string, settings: SalonSettings): Promise<void> {
  await db.update(tenants).set({ settings: JSON.stringify(settings) }).where(eq(tenants.id, tenantId));
}

export type TenantPatch = Partial<
  Pick<Tenant, "name" | "descriptionUk" | "descriptionEn" | "address" | "addressEn" | "lat" | "lng" | "phone" | "instagram" | "timezone" | "defaultLang" | "theme" | "sheetsId">
>;

/** Changes the given columns and merges `rules` into the settings JSON in one statement (no read-modify-write). */
export async function patchTenant(db: Db, tenantId: string, patch: TenantPatch, rules: Partial<Omit<SalonSettings, "payment">> = {}): Promise<void> {
  const set = { ...patch, ...(Object.keys(rules).length > 0 ? { settings: sql<string>`json_patch(${tenants.settings}, ${JSON.stringify(rules)})` } : {}) };
  if (Object.keys(set).length === 0) return;
  await db.update(tenants).set(set).where(eq(tenants.id, tenantId));
}

/** People with the admin role, for the settings screen. */
export async function adminsOf(db: Db, tenantId: string): Promise<{ tgId: number; name: string; username: string | null }[]> {
  const rows = await db
    .select({ tgId: users.tgId, first: users.firstName, last: users.lastName, username: users.username })
    .from(memberships)
    .innerJoin(users, eq(users.tgId, memberships.tgId))
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, "admin")))
    .all();
  return rows.map((r) => ({ tgId: r.tgId, name: [r.first, r.last].filter(Boolean).join(" "), username: r.username }));
}

export async function addMembership(db: Db, tenantId: string, tgId: number, role: Role, masterId: string | null = null): Promise<void> {
  await db
    .insert(memberships)
    .values({ tenantId, tgId, role, masterId })
    .onConflictDoUpdate({ target: [memberships.tenantId, memberships.tgId, memberships.role], set: { masterId: sql`excluded.master_id` } });
}

export async function rolesOf(db: Db, tenantId: string, tgId: number): Promise<{ role: Role; masterId: string | null }[]> {
  return db
    .select({ role: memberships.role, masterId: memberships.masterId })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.tgId, tgId)))
    .all();
}

export interface StaffMember {
  tgId: number;
  role: Role;
  masterId: string | null;
  lang: Lang;
  botBlocked: boolean;
}

/** Admins and masters of the salon with their bot language — the recipients of F-A9 / §4 notifications. */
export async function staffOf(db: Db, tenantId: string): Promise<StaffMember[]> {
  return db
    .select({ tgId: memberships.tgId, role: memberships.role, masterId: memberships.masterId, lang: users.lang, botBlocked: users.botBlocked })
    .from(memberships)
    .innerJoin(users, eq(users.tgId, memberships.tgId))
    .where(eq(memberships.tenantId, tenantId))
    .all();
}
