// RU-01…06 at the level of src/core/rules.ts (stage 2). API-level checks come with the endpoints (stage 3+).
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../shared/types";
import { cancelDeadlineAt, cancellationOutcome, checkCanBook, checkCanReschedule, isActiveBooking, mustPrepay } from "../src/core/rules";
import { HOUR_MS } from "../src/core/time";

const good = { blocked: false, noShowCount: 0, lateCancelCount: 0 };
const base = { client: good, activeCount: 0, settings: DEFAULT_SETTINGS, paymentMode: "onsite" as const, byAdmin: false };
const NOW = Date.UTC(2026, 11, 15, 10);

describe("rules", () => {
  it("RU-01: limit of 3 future bookings → the 4th is LIMIT_ACTIVE; admin bypasses", () => {
    expect(checkCanBook({ ...base, activeCount: 2 })).toBeNull();
    expect(checkCanBook({ ...base, activeCount: 3 })).toBe("LIMIT_ACTIVE");
    expect(checkCanBook({ ...base, activeCount: 3, byAdmin: true })).toBeNull();
  });

  it("RU-01: only future bookings that hold time count as active", () => {
    const future = NOW + 5 * HOUR_MS;
    expect(isActiveBooking({ startAt: future, status: "confirmed", holdUntil: null }, NOW)).toBe(true);
    expect(isActiveBooking({ startAt: future, status: "pending_approval", holdUntil: null }, NOW)).toBe(true);
    expect(isActiveBooking({ startAt: future, status: "pending_payment", holdUntil: NOW + 1 }, NOW)).toBe(true);
    expect(isActiveBooking({ startAt: future, status: "pending_payment", holdUntil: NOW - 1 }, NOW)).toBe(false);
    expect(isActiveBooking({ startAt: future, status: "cancelled_client", holdUntil: null }, NOW)).toBe(false);
    expect(isActiveBooking({ startAt: NOW - HOUR_MS, status: "confirmed", holdUntil: null }, NOW)).toBe(false);
  });

  it("RU-02: a blocked client → CLIENT_BLOCKED", () => {
    expect(checkCanBook({ ...base, client: { ...good, blocked: true } })).toBe("CLIENT_BLOCKED");
    expect(checkCanBook({ ...base, client: { ...good, blocked: true }, byAdmin: true })).toBeNull();
  });

  it("RU-03: no-shows + late cancels ≥ threshold → pay-on-site is not allowed", () => {
    const risky = { ...good, noShowCount: 1, lateCancelCount: 1 };
    expect(mustPrepay(risky, 2)).toBe(true);
    expect(mustPrepay({ ...good, noShowCount: 1 }, 2)).toBe(false);
    expect(checkCanBook({ ...base, client: risky })).toBe("PREPAY_REQUIRED");
    expect(checkCanBook({ ...base, client: risky, paymentMode: "deposit" })).toBeNull();
    expect(checkCanBook({ ...base, client: risky, byAdmin: true })).toBeNull();
  });

  it("RU-04: cancel before the deadline → refund; after → no refund, late_cancel, counter +1", () => {
    const start = NOW + 10 * HOUR_MS;
    const deadline = cancelDeadlineAt(start, 3);
    expect(deadline).toBe(start - 3 * HOUR_MS);

    expect(cancellationOutcome({ by: "client", now: deadline - 1, cancelDeadlineAt: deadline, paidMinor: 19500 })).toEqual({
      status: "cancelled_client",
      lateCancel: false,
      lateCancelDelta: 0,
      refundMinor: 19500,
    });
    expect(cancellationOutcome({ by: "client", now: deadline, cancelDeadlineAt: deadline, paidMinor: 19500 })).toEqual({
      status: "cancelled_client",
      lateCancel: true,
      lateCancelDelta: 1,
      refundMinor: 0,
    });
  });

  it("RU-05: reschedule after the deadline → DEADLINE_PASSED", () => {
    const deadline = NOW + HOUR_MS;
    expect(checkCanReschedule({ now: deadline - 1, cancelDeadlineAt: deadline, byAdmin: false })).toBeNull();
    expect(checkCanReschedule({ now: deadline, cancelDeadlineAt: deadline, byAdmin: false })).toBe("DEADLINE_PASSED");
    expect(checkCanReschedule({ now: deadline + 1, cancelDeadlineAt: deadline, byAdmin: true })).toBeNull();
  });

  it("RU-06: salon cancellation (incl. a master's sick day) refunds regardless of the deadline", () => {
    const deadline = NOW - HOUR_MS; // already passed
    expect(cancellationOutcome({ by: "salon", now: NOW, cancelDeadlineAt: deadline, paidMinor: 65000 })).toEqual({
      status: "cancelled_salon",
      lateCancel: false,
      lateCancelDelta: 0,
      refundMinor: 65000,
    });
  });
});
