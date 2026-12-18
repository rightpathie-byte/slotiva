// Lists and limits shared by the Worker and the Mini App. No zod here: the Mini App takes its values from this file,
// so that the validation library stays on the server (types come from ./types as before).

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

// ── Limits and lists ────────────────────────────────────────────────────────

export const MAX_SERVICES_PER_VISIT = 3;

export const UNAVAILABLE_REASONS = ["sick", "personal", "other"] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

export const TIMEZONES = ["Europe/Kyiv", "Europe/Warsaw", "Europe/Berlin", "Europe/London"] as const;
