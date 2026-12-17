// Types shared by the Worker and the Mini App: status enums, error codes, salon settings, base DTOs.
// Source of truth: docs/02-prd.md §4–5, docs/06-architecture.md §6–7.
import { z } from "zod";

// ── Enums ────────────────────────────────────────────────────────────────────

export const TENANT_MODES = ["demo", "production"] as const;
export type TenantMode = (typeof TENANT_MODES)[number];

export const PRESETS = ["salon", "barbershop", "sto", "clinic"] as const;
export type PresetId = (typeof PRESETS)[number];

export const THEMES = ["powder", "sage", "sand"] as const;
export type ThemeId = (typeof THEMES)[number];

export const LANGS = ["uk", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const ROLES = ["admin", "master"] as const;
export type Role = (typeof ROLES)[number];

export const BOOKING_STATUSES = [
  "pending_payment",
  "pending_approval",
  "confirmed",
  "completed",
  "no_show",
  "cancelled_client",
  "cancelled_salon",
  "expired",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Statuses that hold the master's time (pending_payment only while hold_until > now). §9.1 */
export const TIME_HOLDING_STATUSES = ["pending_payment", "pending_approval", "confirmed"] as const satisfies readonly BookingStatus[];

export const BOOKING_SOURCES = ["telegram", "phone"] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

/** Salon-level payment mode. */
export const PAYMENT_MODES = ["onsite", "deposit", "full"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Service-level payment mode: `inherit` = use the salon setting. */
export const SERVICE_PAYMENT_MODES = ["inherit", ...PAYMENT_MODES] as const;
export type ServicePaymentMode = (typeof SERVICE_PAYMENT_MODES)[number];

export const PREPAY_TYPES = ["fixed", "percent"] as const;
export type PrepayType = (typeof PREPAY_TYPES)[number];

export const PAYMENT_KINDS = ["deposit", "full"] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const PAYMENT_STATUSES = ["created", "processing", "success", "failure", "expired", "reversed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = ["requested", "processing", "done", "failed"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const JOB_KINDS = ["reminder24", "reminder2", "review", "expire_payment", "digest", "sheets_sync"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ["pending", "done", "cancelled", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const TIME_OFF_KINDS = ["dayoff", "vacation", "sick", "blocked"] as const;
export type TimeOffKind = (typeof TIME_OFF_KINDS)[number];

// ── Errors (§7.1) ────────────────────────────────────────────────────────────

export const ERROR_CODES = [
  "UNAUTHORIZED",
  "INIT_DATA_EXPIRED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "SLOT_TAKEN",
  "LIMIT_ACTIVE",
  "CLIENT_BLOCKED",
  "PREPAY_REQUIRED",
  "DEADLINE_PASSED",
  "OUT_OF_HOURS",
  "OVERLAP",
  "HAS_BOOKINGS",
  "VERSION_CONFLICT",
  "PAYMENT_FAILED",
  "SHEETS_NO_ACCESS",
  "RATE_LIMITED",
  "DEMO_BUSY",
  "DEMO_LIMIT",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: { code: ErrorCode; details?: Record<string, unknown> };
}

// ── Salon settings (02-prd §4) ───────────────────────────────────────────────

const minutesOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const paymentSettingsSchema = z.object({
  mode: z.enum(PAYMENT_MODES),
  prepayType: z.enum(PREPAY_TYPES),
  /** fixed: kopiyky; percent: 1–100. */
  prepayValue: z.number().int().min(0),
});

export const settingsSchema = z.object({
  slotStepMin: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  bufferMin: z.number().int().min(0).max(30).multipleOf(5),
  horizonDays: z.number().int().min(1).max(90),
  minLeadMin: z.number().int().min(0).max(24 * 60),
  cancelDeadlineH: z.number().int().min(0).max(72),
  manualApproval: z.boolean(),
  payment: paymentSettingsSchema,
  maxActive: z.number().int().min(1).max(20),
  prepayThreshold: z.number().int().min(1).max(20),
  /** "HH:MM", salon local time. */
  digestTime: minutesOfDay,
  reviewDelayH: z.number().int().min(0).max(72),
});
export type SalonSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: SalonSettings = {
  slotStepMin: 15,
  bufferMin: 10,
  horizonDays: 30,
  minLeadMin: 60,
  cancelDeadlineH: 3,
  manualApproval: false,
  payment: { mode: "onsite", prepayType: "percent", prepayValue: 30 },
  maxActive: 3,
  prepayThreshold: 2,
  digestTime: "20:00",
  reviewDelayH: 2,
};

/** Settings JSON from the db → valid settings; missing or broken fields fall back to the defaults. */
export function parseSettings(json: string | null | undefined): SalonSettings {
  let raw: unknown = {};
  try {
    raw = json ? JSON.parse(json) : {};
  } catch {
    raw = {};
  }
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof SalonSettings)[]) {
    if (key === "payment") continue;
    const one = settingsSchema.shape[key].safeParse(obj[key]);
    if (one.success) merged[key] = one.data;
  }
  const pay = obj.payment && typeof obj.payment === "object" ? (obj.payment as Record<string, unknown>) : {};
  const payment = paymentSettingsSchema.safeParse({ ...DEFAULT_SETTINGS.payment, ...pay });
  merged.payment = payment.success ? payment.data : DEFAULT_SETTINGS.payment;
  return merged as SalonSettings;
}

// ── Base DTOs ────────────────────────────────────────────────────────────────

export interface Localized {
  uk: string;
  en: string;
}

export interface CategoryDto {
  id: string;
  name: Localized;
  icon: string;
  sort: number;
}

export interface ServiceDto {
  id: string;
  categoryId: string;
  name: Localized;
  priceMinor: number;
  durationMin: number;
  paymentMode: ServicePaymentMode;
  icon: string;
  sort: number;
}

export interface MasterDto {
  id: string;
  name: string;
  title: Localized;
  /** `/media/...` or `tg:<file_id>`. */
  photo: string | null;
  serviceIds: string[];
  sort: number;
}

export interface SlotDto {
  startAt: number;
  masterIds: string[];
}

// ── API: request schemas (06-architecture §7.2, 08-quality §3.3) ────────────

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idString = z.string().min(1).max(120);
/** A master id or "any" (any free master). */
const masterChoice = z.union([z.literal("any"), idString]);
/** "a,b,c" in a query string → 1–3 distinct ids (SL-08: up to 3 services per visit). */
const servicesCsv = z
  .string()
  .max(400)
  .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(idString).min(1).max(3).refine((a) => new Set(a).size === a.length));

export const MAX_SERVICES_PER_VISIT = 3;

export const patchMeSchema = z.object({
  lang: z.enum(LANGS).optional(),
  name: z.string().trim().min(1).max(60).optional(),
  /** Typed by hand on S-CONTACT or in the profile (decision 108); the server normalizes it. */
  phone: z.string().trim().min(1).max(30).optional(),
});

/** The client moves this booking (`whole`: all of its visit): its own old time is free, its services are as booked. */
const movingFields = { move: idString.optional(), whole: z.literal("1").optional() };

export const availabilityQuerySchema = z.object({
  services: servicesCsv,
  master: masterChoice,
  from: dateString,
  days: z.coerce.number().int().min(1).max(31).default(14),
  ...movingFields,
});

export const slotsQuerySchema = z.object({ services: servicesCsv, master: masterChoice, date: dateString, ...movingFields });

export const nearestQuerySchema = z.object({ services: servicesCsv, master: masterChoice });

export const createBookingSchema = z.object({
  services: z.array(idString).min(1).max(MAX_SERVICES_PER_VISIT).refine((a) => new Set(a).size === a.length),
  master: masterChoice,
  startAt: z.number().int().positive(),
  name: z.string().trim().min(1).max(60),
  /** true: the client wants to pay at the salon. Refused with PREPAY_REQUIRED over the no-show threshold (RU-03). */
  payOnSite: z.boolean().optional(),
  /** Made by the Mini App once per booking attempt (E7). */
  idempotencyKey: z.string().min(8).max(64),
});

/** Timetables for a visit to several masters: for these services, or for the client's own visit to be moved. */
export const plansQuerySchema = z
  .object({ services: servicesCsv.optional(), visit: idString.optional() })
  .refine((q) => (q.services === undefined) !== (q.visit === undefined));

const partServices = z.array(idString).min(1).max(MAX_SERVICES_PER_VISIT);

/** The parts of one visit: up to three services in all, none of them twice. */
const oneVisit = ({ parts }: { parts: readonly { services: readonly string[] }[] }) => {
  const all = parts.flatMap((p) => p.services);
  return all.length <= MAX_SERVICES_PER_VISIT && new Set(all).size === all.length;
};

/** One client, one visit, several masters: all parts are booked or none. */
export const createVisitSchema = z
  .object({
    parts: z.array(z.object({ services: partServices, master: masterChoice, startAt: z.number().int().positive() })).min(2).max(MAX_SERVICES_PER_VISIT),
    name: createBookingSchema.shape.name,
    payOnSite: z.boolean().optional(),
    idempotencyKey: createBookingSchema.shape.idempotencyKey,
  })
  .refine(oneVisit, { path: ["parts"] });

export const rescheduleVisitSchema = z.object({
  parts: z.array(z.object({ bookingId: idString, startAt: z.number().int().positive(), master: masterChoice.optional() })).min(1).max(MAX_SERVICES_PER_VISIT),
});

export const rescheduleSchema = z.object({ startAt: z.number().int().positive(), master: masterChoice.optional() });

export const myBookingsQuerySchema = z.object({ tab: z.enum(["upcoming", "past"]).default("upcoming") });

export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});

// ── API: responses ───────────────────────────────────────────────────────────

export interface MeDto {
  tgId: number;
  firstName: string;
  lang: Lang;
  hasPhone: boolean;
  /** The user's own phone (shown on S-CONFIRM), null until shared via requestContact. */
  phone: string | null;
  /** Blocked by the salon: S-BLOCKED instead of the services list (C-13). */
  blocked: boolean;
  /** Name the client gave on S-CONFIRM (null before the first booking). */
  clientName: string | null;
  /** Over the no-show threshold: "pay on site" is not offered (C-13). */
  mustPrepay: boolean;
  roles: { client: true; admin: boolean; masterId: string | null };
  mode: TenantMode;
  salon: { name: string; preset: PresetId; theme: ThemeId };
  /** Demo only: developer contacts for Profile → «Хочу такого бота» (D-05). Empty in production. */
  devLinks: { label: string; url: string }[];
}

export interface SalonDto {
  name: string;
  tagline: Localized;
  description: Localized;
  address: Localized | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  instagram: string | null;
  cover: string | null;
  timezone: string;
  theme: ThemeId;
  rules: {
    horizonDays: number;
    cancelDeadlineH: number;
    paymentMode: PaymentMode;
    prepayType: PrepayType;
    prepayValue: number;
  };
  categories: CategoryDto[];
  services: ServiceDto[];
  masters: (MasterDto & { rating: { avg: number; count: number } | null })[];
}

export interface AvailabilityDayDto {
  date: string;
  /** Free slots that day (0 = day off / fully booked). */
  free: number;
}

export interface DaySlotsDto {
  date: string;
  /** Local time < 12:00 / 12:00–17:00 / ≥ 17:00 (04-flows S-TIME). */
  morning: SlotDto[];
  afternoon: SlotDto[];
  evening: SlotDto[];
}

export interface BookingItemDto {
  serviceId: string;
  name: Localized;
  priceMinor: number;
  durationMin: number;
}

/** A ready-made timetable (decision 113). */
export interface PlanDto {
  kind: "one_day" | "weekend" | "afternoon" | "morning" | "two_days" | "other_day";
  waitMin: number;
  /** In time order. */
  parts: { bookingId: string | null; services: string[]; masterId: string; startAt: number; endAt: number }[];
}

export interface BookingDto {
  id: string;
  /** The same in all bookings of one visit to several masters. */
  groupId: string | null;
  status: BookingStatus;
  masterId: string;
  masterName: string;
  startAt: number;
  endAt: number;
  items: BookingItemDto[];
  totalMinor: number;
  prepayMinor: number;
  paymentMode: PaymentMode;
  cancelDeadlineAt: number;
  holdUntil: number | null;
  lateCancel: boolean;
  reviewed: boolean;
  /** "Add to calendar" link (HMAC-signed), null if the server has no LINK_SECRET. */
  icsUrl: string | null;
}

/** S-PAY-WAIT (F-C3). */
export interface PaymentStateDto {
  bookingStatus: BookingStatus;
  /** How long the time is still held, ms (not a moment: the phone's clock may be wrong). */
  holdLeftMs: number;
  /** The newest invoice. */
  paymentStatus: PaymentStatus | null;
  /** Where to pay; null = nothing to pay any more. */
  pageUrl: string | null;
  /** «Оплачу на місці» may be offered. */
  canPayOnsite: boolean;
  /** The money is on its way back (or already there). */
  refunding: boolean;
}

// ── Admin and master API (06-architecture §7.3–7.4) ─────────────────────────

const versionField = z.number().int().positive();
const momentField = z.number().int().positive();

export const adminScheduleQuerySchema = z.object({ from: dateString, to: dateString });

/** Every admin action on a booking carries the version the screen showed (E21, OV-08). */
export const versionSchema = z.object({ version: versionField });

/** `visit`: cancel the client's whole visit, not only this master's part. */
export const adminCancelSchema = z.object({ version: versionField, scope: z.enum(["one", "visit"]).default("one") });

export const adminRescheduleSchema = z.object({ version: versionField, startAt: momentField, master: idString.optional() });

const adminClient = z.union([
  z.object({ id: idString }),
  z.object({ name: z.string().trim().min(1).max(60), phone: z.string().trim().min(5).max(24) }),
]);

export const adminCreateBookingSchema = z.object({
  client: adminClient,
  services: z.array(idString).min(1).max(MAX_SERVICES_PER_VISIT).refine((a) => new Set(a).size === a.length),
  master: idString,
  startAt: momentField,
  idempotencyKey: z.string().min(8).max(64),
});

/** The admin books one visit to several masters: all parts or none. */
export const adminCreateVisitSchema = z
  .object({
    client: adminClient,
    parts: z.array(z.object({ services: partServices, master: idString, startAt: momentField })).min(2).max(MAX_SERVICES_PER_VISIT),
    idempotencyKey: z.string().min(8).max(64),
  })
  .refine(oneVisit, { path: ["parts"] });

export const timeOffSchema = z
  .object({
    startAt: momentField,
    endAt: momentField,
    kind: z.enum(TIME_OFF_KINDS).default("blocked"),
    note: z.string().trim().max(120).optional(),
  })
  .refine((v) => v.endAt > v.startAt && v.endAt - v.startAt <= 62 * 24 * 3_600_000, { path: ["endAt"] });

// ── Catalog editing (A-05, A-06, A-07) ──

const nameString = z.string().trim().min(1).max(80);
const iconString = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
/** Minute of the local day, 0…1440. */
const dayMinute = z.number().int().min(0).max(24 * 60);

/** An empty English name falls back to the Ukrainian one. */
export const categoryInputSchema = z.object({ nameUk: nameString, nameEn: z.string().trim().max(80).default(""), icon: iconString });

export const serviceInputSchema = z.object({
  categoryId: idString,
  nameUk: nameString,
  nameEn: z.string().trim().max(80).default(""),
  priceMinor: z.number().int().min(0).max(100_000_000),
  durationMin: z.number().int().min(15).max(480).multipleOf(15),
  paymentMode: z.enum(SERVICE_PAYMENT_MODES),
  icon: iconString,
  visible: z.boolean(),
});

export const masterInputSchema = z.object({
  name: nameString,
  titleUk: z.string().trim().max(80).default(""),
  titleEn: z.string().trim().max(80).default(""),
  serviceIds: z.array(idString).max(200).refine((a) => new Set(a).size === a.length),
  visible: z.boolean(),
});

export const orderSchema = z.object({ ids: z.array(idString).min(1).max(200).refine((a) => new Set(a).size === a.length) });

const weekRange = z.object({ weekday: z.number().int().min(0).max(6), startMin: dayMinute, endMin: dayMinute });
/** One master's whole week: working hours and breaks together. */
export const hoursInputSchema = z.object({ hours: z.array(weekRange).max(28), breaks: z.array(weekRange).max(42) });

// ── «Майстер не може працювати» (F-A8) ──

export const UNAVAILABLE_REASONS = ["sick", "personal", "other"] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];
/** Decisions per request: each one is several D1 queries and messages (Free plan: 50 subrequests). */
export const MAX_DECISIONS = 2;

export const unavailablePreviewSchema = z.object({ from: dateString, to: dateString });
export const unavailableApplySchema = unavailablePreviewSchema.extend({
  reason: z.enum(UNAVAILABLE_REASONS),
  decisions: z
    .array(
      z.discriminatedUnion("action", [
        z.object({ bookingId: idString, version: versionField, action: z.literal("transfer"), toMaster: idString }),
        z.object({ bookingId: idString, version: versionField, action: z.literal("cancel") }),
      ]),
    )
    .max(MAX_DECISIONS),
});

export const clientSearchSchema = z.object({ q: z.string().trim().max(60).default("") });

export interface AdminBookingItemDto {
  serviceId: string;
  name: Localized;
  priceMinor: number;
  durationMin: number;
}

/** A booking on the admin / master schedule. `synthetic`: a demo visit of a made-up client (stage 10). */
export interface AdminBookingDto {
  id: string;
  synthetic: boolean;
  masterId: string;
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  source: BookingSource;
  totalMinor: number;
  prepayMinor: number;
  version: number;
  items: AdminBookingItemDto[];
}

export interface DayRangeDto {
  masterId: string;
  /** 0 = Monday. */
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface TimeOffDto {
  id: string;
  masterId: string;
  startAt: number;
  endAt: number;
  kind: TimeOffKind;
  note: string | null;
}

export interface AdminMasterDto extends MasterDto {
  visible: boolean;
}

export interface AdminScheduleDto {
  from: string;
  to: string;
  /** Minutes kept free after each booking: the Mini App marks busy times the same way the server does. */
  bufferMin: number;
  masters: AdminMasterDto[];
  /** Weekly working hours and breaks; the Mini App lays them on the dates. */
  hours: DayRangeDto[];
  breaks: DayRangeDto[];
  timeOff: TimeOffDto[];
  bookings: AdminBookingDto[];
}

export interface AdminClientDto {
  id: string;
  name: string;
  phone: string | null;
  /** Telegram username for «Написати», if the client has one. */
  username: string | null;
  hasTelegram: boolean;
  visits: number;
  noShows: number;
  lateCancels: number;
  blocked: boolean;
  /** Demo: a made-up client, only to look at. */
  synthetic?: boolean;
}

export interface AdminBookingCardDto {
  booking: AdminBookingDto & { paymentMode: PaymentMode; lateCancel: boolean; cancelDeadlineAt: number };
  client: AdminClientDto;
  /** The client's other bookings, newest first (≤ 10). */
  history: { id: string; startAt: number; status: BookingStatus; masterId: string; services: Localized[] }[];
  /** The other bookings of the same visit to several masters, in time order. */
  visit: { id: string; startAt: number; endAt: number; status: BookingStatus; masterId: string; services: Localized[]; totalMinor: number; prepayMinor: number }[];
}

export interface InviteDto {
  link: string;
  expiresAt: number;
}

export interface MasterScheduleDto {
  masterId: string;
  bookings: AdminBookingDto[];
}

export interface AdminServiceDto extends ServiceDto {
  visible: boolean;
}

/** «Послуги» and «Майстри»: the whole catalog, hidden items included. */
export interface AdminCatalogDto {
  categories: CategoryDto[];
  services: AdminServiceDto[];
  masters: AdminMasterDto[];
  /** Icons of the salon's niche to choose from (A-05). */
  icons: string[];
}

export interface AdminHoursDto {
  masterId: string;
  hours: WeekRangeDto[];
  breaks: WeekRangeDto[];
  /** Time off that has not ended yet, soonest first. */
  timeOff: TimeOffDto[];
}

export type WeekRangeDto = Omit<DayRangeDto, "masterId">;

export interface AffectedBookingDto {
  booking: AdminBookingDto;
  /** Masters who do these services and are free at this time. */
  masters: string[];
  /** false = the client has no Telegram and must be called. */
  notified: boolean;
}

export interface UnavailablePreviewDto {
  bookings: AffectedBookingDto[];
}

export interface UnavailableApplyDto {
  results: { bookingId: string; ok: boolean; code?: ErrorCode }[];
}

export interface AdminClientCardDto {
  client: AdminClientDto & { botBlocked: boolean };
  /** Sum of completed visits, kopiyky. */
  spentMinor: number;
  /** Newest first (≤ 50). */
  bookings: { id: string; startAt: number; status: BookingStatus; masterName: string; totalMinor: number; services: Localized[] }[];
  reviews: { id: string; rating: number; comment: string | null; createdAt: number; masterName: string }[];
}

// ── Demo (06-architecture §7.5) ──────────────────────────────────────────────

export const demoPresetSchema = z.object({ preset: z.enum(PRESETS) });
export const demoThemeSchema = z.object({ theme: z.enum(THEMES) });

// ── Statistics (A-09) ────────────────────────────────────────────────────────

export const statsQuerySchema = z.object({ from: dateString, to: dateString });

/** Percentages are whole numbers; null = nothing to count from. */
export interface StatsFiguresDto {
  bookings: number;
  revenueMinor: number;
  /** The part of the revenue paid online. */
  paidMinor: number;
  avgCheckMinor: number | null;
  cancelPct: number | null;
  noShowPct: number | null;
  rating: number | null;
}

export interface StatsDto {
  from: string;
  to: string;
  current: StatsFiguresDto;
  /** The same figures of the period right before (the previous week, month or as many days). */
  previous: StatsFiguresDto;
  days: { date: string; count: number }[];
  topServices: { id: string; name: Localized; count: number; pct: number }[];
  masters: { id: string; name: string; loadPct: number }[];
}

// ── Salon settings screen (A-11) ─────────────────────────────────────────────

/** Time zones offered in the settings. */
export const TIMEZONES = ["Europe/Kyiv", "Europe/Warsaw", "Europe/Berlin", "Europe/London"] as const;

const optionalText = (max: number) => z.string().trim().max(max).optional();

/** Profile fields; an empty string clears an optional one. Only the changed fields are sent. */
export const salonPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  descriptionUk: optionalText(500),
  descriptionEn: optionalText(500),
  address: optionalText(160),
  addressEn: optionalText(160),
  /** Both at once, or null = no point on the map. */
  geo: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().optional(),
  phone: optionalText(24),
  instagram: optionalText(120),
  timezone: z.enum(TIMEZONES).optional(),
  defaultLang: z.enum(LANGS).optional(),
});

/** Always the whole rule: a percent must not be read as a sum (or the other way round) halfway. */
export const paymentPatchSchema = paymentSettingsSchema.refine(
  (p) => (p.prepayType === "percent" ? p.prepayValue >= 1 && p.prepayValue <= 100 : p.prepayValue >= 100 && p.prepayValue <= 10_000_000 && p.prepayValue % 100 === 0),
  { path: ["prepayValue"] },
);

export const rulesPatchSchema = z.strictObject({
  slotStepMin: settingsSchema.shape.slotStepMin.optional(),
  bufferMin: settingsSchema.shape.bufferMin.optional(),
  horizonDays: settingsSchema.shape.horizonDays.optional(),
  minLeadMin: settingsSchema.shape.minLeadMin.optional(),
  cancelDeadlineH: settingsSchema.shape.cancelDeadlineH.optional(),
  manualApproval: settingsSchema.shape.manualApproval.optional(),
  payment: paymentPatchSchema.optional(),
  maxActive: settingsSchema.shape.maxActive.optional(),
  prepayThreshold: settingsSchema.shape.prepayThreshold.optional(),
});

export const settingsPatchSchema = z.strictObject({
  salon: salonPatchSchema.optional(),
  rules: rulesPatchSchema.optional(),
  theme: z.enum(THEMES).optional(),
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export interface AdminSettingsDto {
  salon: {
    name: string;
    descriptionUk: string;
    descriptionEn: string;
    address: string;
    addressEn: string;
    geo: { lat: number; lng: number } | null;
    phone: string;
    instagram: string;
    timezone: string;
    defaultLang: Lang;
  };
  rules: SalonSettings;
  theme: ThemeId;
  admins: { tgId: number; name: string; username: string | null }[];
}

// ── Google Sheets (A-10) ─────────────────────────────────────────────────────

export const sheetsConnectSchema = z.object({ link: z.string().trim().min(1).max(300) });

export interface SheetsDto {
  /** Whom to share the spreadsheet with; null = the server has no Google key. */
  serviceEmail: string | null;
  /** The connected spreadsheet, null = not connected. */
  url: string | null;
  /** Demo: one spreadsheet shared by all sandboxes, names and phones hidden. It cannot be changed. */
  shared: boolean;
  /** Bookings whose last export failed. */
  failing: number;
}
