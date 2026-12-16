// Overlaps and booking creation through the real API (08-quality §2.2, OV-01…08).
import { describe, expect, it } from "vitest";
import { newId } from "../src/core/ids";
import { planBookingJobs } from "../src/core/jobs";
import { createBooking, getBooking, updateBookingStatus } from "../src/db/repos/bookings";
import { ensureClientForTg } from "../src/db/repos/clients";
import { jobsForRef } from "../src/db/repos/jobs";
import { updateTenantSettings } from "../src/db/repos/tenants";
import { DEFAULT_SETTINGS } from "../shared/types";
import { bookingBody, createTestApi, H, kyiv, MARYNA, MIN, NOW, OKSANA, productionSalon, SVC, type TestApi } from "./helpers/api";

const TUE = "2026-12-15";
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const IRA = { id: 202, first_name: "Іра", language_code: "uk" };

async function prodApi(): Promise<{ api: TestApi; tenantId: string }> {
  const api = createTestApi({ MODE: "production" });
  const tenant = await productionSalon(api);
  return { api, tenantId: tenant.id };
}

function bookingCount(api: TestApi): number {
  return Number((api.t.sqlite.prepare("select count(*) as n from bookings").get() as { n: number }).n);
}

describe("OV-01: two parallel POST /api/bookings for the same slot", () => {
  it("one 201, the other 409 SLOT_TAKEN with 3 alternatives — and both reached the conditional insert", async () => {
    const { api, tenantId } = await prodApi();
    // Barrier: each request waits at its booking-insert batch until the other arrives there too. If the code-level
    // pre-check stopped one of them, the barrier would never open and the test would time out. So the database
    // guard alone decides the winner.
    let arrived = 0;
    let open!: () => void;
    const bothThere = new Promise<void>((r) => (open = r));
    api.hooks.beforeBookingInsert = async () => {
      arrived += 1;
      if (arrived === 2) open();
      await bothThere;
    };
    const startAt = kyiv(TUE, "11:00");
    const [a, b] = await Promise.all([
      api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, startAt)),
      api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, startAt)),
    ]);
    expect(arrived).toBe(2);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const lost = a.status === 409 ? a : b;
    expect(lost.body.error.code).toBe("SLOT_TAKEN");
    expect(lost.body.error.details.alternatives).toHaveLength(3);
    for (const alt of lost.body.error.details.alternatives) expect(alt.masterIds).toEqual([OKSANA(tenantId)]);
    expect(bookingCount(api)).toBe(1);
  });

  it("E1: alternatives are the free times nearest to the one asked for", async () => {
    const { api, tenantId } = await prodApi();
    await updateTenantSettings(api.t.db, tenantId, { ...DEFAULT_SETTINGS, bufferMin: 0 });
    const startAt = kyiv(TUE, "11:00");
    expect((await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, startAt))).status).toBe(201);
    const r = await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, startAt));
    expect(r.status).toBe(409);
    const times = r.body.error.details.alternatives.map((s: { startAt: number }) => s.startAt);
    // 11:00–12:00 is taken; closest free starts (step 15): 10:00 and 12:00, then 12:15.
    expect(times.sort()).toEqual([kyiv(TUE, "10:00"), kyiv(TUE, "12:00"), kyiv(TUE, "12:15")].sort());
  });
});

describe("OV-02: buffer between bookings", () => {
  it("with a 15-minute buffer the next booking can't start right at the end", async () => {
    const { api, tenantId } = await prodApi();
    await updateTenantSettings(api.t.db, tenantId, { ...DEFAULT_SETTINGS, bufferMin: 15 });
    expect((await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")))).status).toBe(201);
    const back = await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "11:00")));
    expect(back.status).toBe(409);
    expect(back.body.error.code).toBe("SLOT_TAKEN");
    expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "11:15")))).status).toBe(201);
  });

  it("OV-02: a new salon has 10 minutes between bookings from the start", () => expect(DEFAULT_SETTINGS.bufferMin).toBe(10));

  it("without a buffer back-to-back is allowed", async () => {
    const { api, tenantId } = await prodApi();
    await updateTenantSettings(api.t.db, tenantId, { ...DEFAULT_SETTINGS, bufferMin: 0 });
    expect((await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")))).status).toBe(201);
    expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "11:00")))).status).toBe(201);
  });
});

describe("OV-03: idempotency key (E7)", () => {
  it("the same key again returns the same booking, no duplicate", async () => {
    const { api, tenantId } = await prodApi();
    const body = bookingBody(tenantId, kyiv(TUE, "10:00"));
    const first = await api.as(ANNA)("POST", "/api/bookings", body);
    const again = await api.as(ANNA)("POST", "/api/bookings", body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.booking.id).toBe(first.body.booking.id);
    expect(bookingCount(api)).toBe(1);
  });

  it("a double tap (two parallel requests, one key) makes one booking", async () => {
    const { api, tenantId } = await prodApi();
    const body = bookingBody(tenantId, kyiv(TUE, "10:00"));
    const [a, b] = await Promise.all([api.as(ANNA)("POST", "/api/bookings", body), api.as(ANNA)("POST", "/api/bookings", body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.booking.id).toBe(b.body.booking.id);
    expect(bookingCount(api)).toBe(1);
  });

  it("another client's key is not theirs to replay", async () => {
    const { api, tenantId } = await prodApi();
    const body = bookingBody(tenantId, kyiv(TUE, "10:00"));
    await api.as(ANNA)("POST", "/api/bookings", body);
    const r = await api.as(IRA)("POST", "/api/bookings", body);
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("VALIDATION");
  });
});

describe("OV-04: reschedule onto a time that overlaps only itself", () => {
  it("is allowed, and reminders follow the new time (E14)", async () => {
    const { api, tenantId } = await prodApi();
    const made = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv("2026-12-16", "10:00")));
    const id = made.body.booking.id as string;
    const r = await api.as(ANNA)("POST", `/api/bookings/${id}/reschedule`, { startAt: kyiv("2026-12-16", "10:30") });
    expect(r.status).toBe(200);
    expect(r.body.booking.startAt).toBe(kyiv("2026-12-16", "10:30"));
    expect(r.body.booking.endAt).toBe(kyiv("2026-12-16", "11:30"));
    const jobs = await jobsForRef(api.t.db, tenantId, id);
    const r24 = jobs.find((j) => j.kind === "reminder24");
    expect(r24?.runAt).toBe(kyiv("2026-12-16", "10:30") - 24 * H);
    expect(r24?.status).toBe("pending");
  });

  it("onto someone else's booking → 409 SLOT_TAKEN", async () => {
    const { api, tenantId } = await prodApi();
    await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "12:00")));
    const mine = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    const r = await api.as(ANNA)("POST", `/api/bookings/${mine.body.booking.id}/reschedule`, { startAt: kyiv(TUE, "11:30") });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("SLOT_TAKEN");
  });

  it("E14: reminders already sent are planned again for the new time", async () => {
    const { api, tenantId } = await prodApi();
    const made = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv("2026-12-17", "10:00")));
    const id = made.body.booking.id as string;
    api.t.sqlite.prepare("update scheduled_jobs set status = 'done' where kind = 'reminder24'").run();
    await api.as(ANNA)("POST", `/api/bookings/${id}/reschedule`, { startAt: kyiv("2026-12-18", "10:00") });
    const r24 = (await jobsForRef(api.t.db, tenantId, id)).find((j) => j.kind === "reminder24");
    expect(r24).toMatchObject({ status: "pending", runAt: kyiv("2026-12-18", "10:00") - 24 * H });
  });
});

describe("OV-05: «any master»", () => {
  it("if the first master is taken at the moment of insert, the booking goes to the next one", async () => {
    const { api, tenantId } = await prodApi();
    const startAt = kyiv(TUE, "10:00");
    // Both Oksana and Maryna do a classic manicure. Oksana goes first (same load, lower sort);
    // right before the insert someone else takes her.
    let once = false;
    api.hooks.beforeBookingInsert = async () => {
      if (once) return;
      once = true;
      const other = await ensureClientForTg(api.t.db, tenantId, { tgId: 999, name: "Інша", phone: null, now: NOW });
      await createBooking(
        api.t.db,
        tenantId,
        {
          id: newId(),
          locationId: `${tenantId}:loc:main`,
          clientId: other.id,
          masterId: OKSANA(tenantId),
          startAt,
          endAt: startAt + H,
          status: "confirmed",
          source: "phone",
          totalMinor: 0,
          prepayMinor: 0,
          paymentMode: "onsite",
          cancelDeadlineAt: startAt - 3 * H,
          holdUntil: null,
          idempotencyKey: newId(),
        },
        [],
        [],
        { now: NOW, bufferMin: 0 },
      );
    };
    const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, startAt, { master: "any" }));
    expect(r.status).toBe(201);
    expect(r.body.booking.masterId).toBe(MARYNA(tenantId));
  });
});

describe("OV-06: outside working hours", () => {
  it.each([
    ["before opening", "09:00"],
    ["in the break", "14:00"],
    ["off the 15-minute grid", "10:07"],
    ["ends after closing", "18:30"],
  ])("%s → 422 OUT_OF_HOURS", async (_name, hhmm) => {
    const { api, tenantId } = await prodApi();
    const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, hhmm)));
    expect(r.status).toBe(422);
    expect(r.body).toEqual({ error: { code: "OUT_OF_HOURS" } });
  });

  it("a day off → 422 OUT_OF_HOURS (Oksana does not work on Sunday)", async () => {
    const { api, tenantId } = await prodApi();
    const r = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv("2026-12-20", "11:00")));
    expect(r.body.error.code).toBe("OUT_OF_HOURS");
  });
});

describe("OV-07: price is fixed at booking time (E9)", () => {
  it("a later price change does not touch booking_items", async () => {
    const { api, tenantId } = await prodApi();
    const made = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    expect(made.body.booking.totalMinor).toBe(45_000);
    api.t.sqlite.prepare("update services set price_minor = 99900 where id = ?").run(SVC(tenantId, "manicure-classic"));
    const my = await api.as(ANNA)("GET", "/api/bookings/my?tab=upcoming");
    expect(my.body.bookings[0].items[0].priceMinor).toBe(45_000);
    expect(my.body.bookings[0].totalMinor).toBe(45_000);
    const next = await api.as(IRA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "12:00")));
    expect(next.body.booking.totalMinor).toBe(99_900);
  });
});

describe("OV-08: optimistic locking", () => {
  it("an action with a stale version changes nothing", async () => {
    const { api, tenantId } = await prodApi();
    const made = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    const id = made.body.booking.id as string;
    expect(await updateBookingStatus(api.t.db, tenantId, id, 1, { status: "completed" }, NOW)).toBe(true);
    expect(await updateBookingStatus(api.t.db, tenantId, id, 1, { status: "no_show" }, NOW)).toBe(false);
    expect((await getBooking(api.t.db, tenantId, id))?.status).toBe("completed");
  });
});

describe("Jobs planned with a booking (E12, E13)", () => {
  it("more than 24 h ahead: both reminders, review, no payment expiry", () => {
    const startAt = NOW + 48 * H;
    const jobs = planBookingJobs({ startAt, endAt: startAt + H, now: NOW, reviewDelayH: 2, holdUntil: null });
    expect(jobs.map((j) => j.kind)).toEqual(["reminder24", "reminder2", "review"]);
    expect(jobs.find((j) => j.kind === "review")?.runAt).toBe(startAt + 3 * H);
  });

  it("E12: less than 24 h ahead — no 24-hour reminder", () => {
    const jobs = planBookingJobs({ startAt: NOW + 5 * H, endAt: NOW + 6 * H, now: NOW, reviewDelayH: 2, holdUntil: null });
    expect(jobs.map((j) => j.kind)).toEqual(["reminder2", "review"]);
  });

  it("E13: less than 2 h ahead — no reminders at all; pending payment gets expire_payment", () => {
    const jobs = planBookingJobs({ startAt: NOW + 90 * MIN, endAt: NOW + 150 * MIN, now: NOW, reviewDelayH: 2, holdUntil: NOW + 15 * MIN });
    expect(jobs.map((j) => j.kind)).toEqual(["review", "expire_payment"]);
  });

  it("the API stores them with the booking", async () => {
    const { api, tenantId } = await prodApi();
    const made = await api.as(ANNA)("POST", "/api/bookings", bookingBody(tenantId, kyiv(TUE, "10:00")));
    const kinds = (await jobsForRef(api.t.db, tenantId, made.body.booking.id)).map((j) => j.kind).sort();
    expect(kinds).toEqual(["reminder2", "reminder24", "review"]);
  });
});
