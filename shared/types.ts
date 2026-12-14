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
  "RATE_LIMITED",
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
  bufferMin: 0,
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
