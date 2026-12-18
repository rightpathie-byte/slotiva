// Drizzle schema = docs/06-architecture.md §6.1. Moments: unix ms UTC (integer). Money: kopiyky (integer).
// IDs: text (crypto.randomUUID() or deterministic preset ids, see src/presets/index.ts).
//
// Foreign keys: only to tenants, users, clients and bookings. Catalog references (location_id, master_id,
// service_id, category_id) have NO foreign key on purpose: in demo mode the catalog lives in the preset code until
// the first edit (§5), so a booking may point at a master that is not in D1 yet.
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type {
  BookingSource,
  BookingStatus,
  JobKind,
  JobStatus,
  Lang,
  PaymentKind,
  PaymentMode,
  PaymentStatus,
  PresetId,
  RefundStatus,
  Role,
  ServicePaymentMode,
  TenantMode,
  ThemeId,
  TimeOffKind,
} from "../../shared/types";

const bool = (name: string) => integer(name, { mode: "boolean" });

export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    mode: text("mode").$type<TenantMode>().notNull(),
    ownerTgId: integer("owner_tg_id"),
    preset: text("preset").$type<PresetId>().notNull(),
    theme: text("theme").$type<ThemeId>().notNull(),
    name: text("name").notNull(),
    taglineUk: text("tagline_uk").notNull(),
    taglineEn: text("tagline_en").notNull(),
    descriptionUk: text("description_uk").notNull(),
    descriptionEn: text("description_en").notNull(),
    address: text("address"),
    /** Shown to clients who use English; null = `address` (decision 56). */
    addressEn: text("address_en"),
    lat: real("lat"),
    lng: real("lng"),
    phone: text("phone"),
    instagram: text("instagram"),
    timezone: text("timezone").notNull(),
    defaultLang: text("default_lang").$type<Lang>().notNull(),
    /** JSON, validated with settingsSchema (shared/types.ts). */
    settings: text("settings").notNull(),
    catalogMaterialized: integer("catalog_materialized").notNull(),
    seed: integer("seed").notNull(),
    demoDay: text("demo_day"),
    /** Demo: what the visitor has changed this demo day, for the daily allowance (DM-08). */
    demoChanges: integer("demo_changes").notNull().default(0),
    sheetsId: text("sheets_id"),
    /** Production: the salon's own cover, `tg:<file_id>`; null = the niche's stock photo (decision 135). */
    cover: text("cover"),
    lastActiveAt: integer("last_active_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("tenants_demo_owner_uq").on(t.ownerTgId).where(sql`mode = 'demo'`),
    index("tenants_mode_active_idx").on(t.mode, t.lastActiveAt),
  ],
);

export const users = sqliteTable("users", {
  tgId: integer("tg_id").primaryKey(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name"),
  username: text("username"),
  lang: text("lang").$type<Lang>().notNull(),
  phone: text("phone"),
  botBlocked: bool("bot_blocked").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const memberships = sqliteTable(
  "memberships",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    tgId: integer("tg_id").notNull().references(() => users.tgId),
    role: text("role").$type<Role>().notNull(),
    masterId: text("master_id"),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.tgId, t.role] })],
);

export const clients = sqliteTable(
  "clients",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    tgId: integer("tg_id"),
    name: text("name").notNull(),
    phone: text("phone"),
    noShowCount: integer("no_show_count").notNull(),
    lateCancelCount: integer("late_cancel_count").notNull(),
    blocked: bool("blocked").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("clients_tenant_tg_uq").on(t.tenantId, t.tgId), index("clients_tenant_phone_idx").on(t.tenantId, t.phone)],
);

export const locations = sqliteTable("locations", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  name: text("name").notNull(),
  address: text("address"),
  lat: real("lat"),
  lng: real("lng"),
});

export const serviceCategories = sqliteTable("service_categories", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  nameUk: text("name_uk").notNull(),
  nameEn: text("name_en").notNull(),
  icon: text("icon").notNull(),
  sort: integer("sort").notNull(),
});

export const services = sqliteTable(
  "services",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    categoryId: text("category_id").notNull(),
    nameUk: text("name_uk").notNull(),
    nameEn: text("name_en").notNull(),
    priceMinor: integer("price_minor").notNull(),
    /** Multiple of 15. */
    durationMin: integer("duration_min").notNull(),
    paymentMode: text("payment_mode").$type<ServicePaymentMode>().notNull(),
    icon: text("icon").notNull(),
    visible: bool("visible").notNull(),
    sort: integer("sort").notNull(),
    deletedAt: integer("deleted_at"),
  },
  (t) => [index("services_tenant_visible_sort_idx").on(t.tenantId, t.visible, t.sort)],
);

export const masters = sqliteTable(
  "masters",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    locationId: text("location_id").notNull(),
    name: text("name").notNull(),
    titleUk: text("title_uk").notNull(),
    titleEn: text("title_en").notNull(),
    /** `/media/...` or `tg:<file_id>`. */
    photo: text("photo"),
    sort: integer("sort").notNull(),
    visible: bool("visible").notNull(),
    deletedAt: integer("deleted_at"),
  },
  (t) => [index("masters_tenant_visible_sort_idx").on(t.tenantId, t.visible, t.sort)],
);

/** Child of masters: always reached through a master of the tenant (no tenant_id, §6.1). */
export const masterServices = sqliteTable(
  "master_services",
  {
    masterId: text("master_id").notNull(),
    serviceId: text("service_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.masterId, t.serviceId] }), index("master_services_service_idx").on(t.serviceId)],
);

export const workingHours = sqliteTable(
  "working_hours",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    masterId: text("master_id").notNull(),
    /** 0 = Monday … 6 = Sunday. */
    weekday: integer("weekday").notNull(),
    startMin: integer("start_min").notNull(),
    endMin: integer("end_min").notNull(),
  },
  (t) => [index("working_hours_master_weekday_idx").on(t.masterId, t.weekday)],
);

export const breaks = sqliteTable("breaks", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  masterId: text("master_id").notNull(),
  weekday: integer("weekday").notNull(),
  startMin: integer("start_min").notNull(),
  endMin: integer("end_min").notNull(),
});

export const timeOff = sqliteTable(
  "time_off",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    masterId: text("master_id").notNull(),
    startAt: integer("start_at").notNull(),
    endAt: integer("end_at").notNull(),
    kind: text("kind").$type<TimeOffKind>().notNull(),
    note: text("note"),
  },
  (t) => [index("time_off_master_start_idx").on(t.masterId, t.startAt)],
);

export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    locationId: text("location_id").notNull(),
    clientId: text("client_id").notNull().references(() => clients.id),
    masterId: text("master_id").notNull(),
    startAt: integer("start_at").notNull(),
    endAt: integer("end_at").notNull(),
    status: text("status").$type<BookingStatus>().notNull(),
    source: text("source").$type<BookingSource>().notNull(),
    totalMinor: integer("total_minor").notNull(),
    prepayMinor: integer("prepay_minor").notNull(),
    paymentMode: text("payment_mode").$type<PaymentMode>().notNull(),
    cancelDeadlineAt: integer("cancel_deadline_at").notNull(),
    holdUntil: integer("hold_until"),
    clientConfirmedAt: integer("client_confirmed_at"),
    lateCancel: bool("late_cancel").notNull(),
    cancelReason: text("cancel_reason"),
    idempotencyKey: text("idempotency_key").notNull(),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** One visit to several masters: the id of its first booking, the same in all of them. null = an ordinary booking. */
    groupId: text("group_id"),
  },
  (t) => [
    uniqueIndex("bookings_tenant_idem_uq").on(t.tenantId, t.idempotencyKey),
    index("bookings_tenant_master_start_idx").on(t.tenantId, t.masterId, t.startAt),
    // Starts with client_id: deleting a client makes SQLite look for their bookings by that column alone.
    index("bookings_client_start_idx").on(t.clientId, t.startAt),
    index("bookings_status_hold_idx").on(t.status, t.holdUntil),
    // Partial: visits still to be completed, so that the every-minute auto-status does not read all the others.
    index("bookings_confirmed_end_idx").on(t.endAt).where(sql`status = 'confirmed'`),
    // Partial: an ordinary booking is not in it and costs no extra write.
    index("bookings_group_idx").on(t.groupId).where(sql`group_id is not null`),
  ],
);

/** Child of bookings: a snapshot of each service at booking time (E9). */
export const bookingItems = sqliteTable(
  "booking_items",
  {
    bookingId: text("booking_id").notNull().references(() => bookings.id),
    position: integer("position").notNull(),
    serviceId: text("service_id").notNull(),
    nameUk: text("name_uk").notNull(),
    nameEn: text("name_en").notNull(),
    priceMinor: integer("price_minor").notNull(),
    durationMin: integer("duration_min").notNull(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.position] })],
);

export const payments = sqliteTable(
  "payments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    /** A visit to several masters is paid with one invoice: the booking whose id is the group's id. */
    bookingId: text("booking_id").notNull().references(() => bookings.id),
    provider: text("provider").notNull(),
    providerInvoiceId: text("provider_invoice_id").unique(),
    kind: text("kind").$type<PaymentKind>().notNull(),
    amountMinor: integer("amount_minor").notNull(),
    status: text("status").$type<PaymentStatus>().notNull(),
    providerModifiedAt: integer("provider_modified_at"),
    refundedMinor: integer("refunded_minor").notNull(),
    refundStatus: text("refund_status").$type<RefundStatus>(),
    refundExtRef: text("refund_ext_ref"),
    pageUrl: text("page_url"),
    lastCheckedAt: integer("last_checked_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** How much has to go back in all (one service of a visit may be cancelled first, another later). */
    refundDueMinor: integer("refund_due_minor").notNull().default(0),
    /** The sum of the refund asked for last (`refundExtRef`). */
    refundMinor: integer("refund_minor"),
  },
  (t) => [
    index("payments_status_created_idx").on(t.status, t.createdAt),
    index("payments_booking_idx").on(t.bookingId),
    // Partial: only refunds in progress are in it, so it costs nothing for ordinary payments.
    index("payments_refund_idx").on(t.refundStatus).where(sql`refund_status in ('requested', 'processing')`),
  ],
);

/** Webhook idempotency (07-payments.md). Global: provider events are not per tenant. */
export const paymentEvents = sqliteTable("payment_events", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  /** invoiceId:modifiedDate:status. */
  eventKey: text("event_key").notNull().unique(),
  receivedAt: integer("received_at").notNull(),
});

export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    bookingId: text("booking_id").notNull().unique().references(() => bookings.id),
    masterId: text("master_id").notNull(),
    clientId: text("client_id").notNull().references(() => clients.id),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("reviews_master_idx").on(t.masterId)],
);

export const scheduledJobs = sqliteTable(
  "scheduled_jobs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    kind: text("kind").$type<JobKind>().notNull(),
    refId: text("ref_id").notNull(),
    runAt: integer("run_at").notNull(),
    status: text("status").$type<JobStatus>().notNull(),
    attempts: integer("attempts").notNull(),
  },
  (t) => [uniqueIndex("scheduled_jobs_kind_ref_uq").on(t.kind, t.refId), index("scheduled_jobs_status_run_idx").on(t.status, t.runAt)],
);

export const invites = sqliteTable("invites", {
  token: text("token").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  role: text("role").$type<Role>().notNull(),
  masterId: text("master_id"),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});

/** What the bot waits for from a user (a review comment). Global: per Telegram user. */
export const botState = sqliteTable("bot_state", {
  tgId: integer("tg_id").primaryKey(),
  awaiting: text("awaiting").$type<"review_comment">().notNull(),
  refId: text("ref_id"),
  expiresAt: integer("expires_at").notNull(),
});

/** One row per local day (DEFAULT_TIMEZONE) for the developer's report. Global: the whole deployment, no salon data. */
export const dailyStats = sqliteTable("daily_stats", {
  day: text("day").primaryKey(),
  errors: integer("errors").notNull(),
  /** When the report about this day was sent; null = not yet. */
  reportedAt: integer("reported_at"),
  /** Demo: sandboxes created that day, for the daily limit. */
  sandboxes: integer("sandboxes").notNull().default(0),
});

export const demoOverrides = sqliteTable(
  "demo_overrides",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    syntheticId: text("synthetic_id").notNull(),
    status: text("status").$type<BookingStatus>().notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.syntheticId] })],
);

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
export type BookingItem = typeof bookingItems.$inferSelect;
export type ScheduledJob = typeof scheduledJobs.$inferSelect;
export type Invite = typeof invites.$inferSelect;
