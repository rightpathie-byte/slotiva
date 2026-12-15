// Statistics (A-09): every figure is compared with a calculation done by hand in the comments.
import { describe, expect, it } from "vitest";
import type { BookingStatus } from "../shared/types";
import { clock } from "../src/api/context";
import { dailyCounts, figures, loadPct, previousPeriod, topServices, workMinutes, type StatsBookingInput } from "../src/core/stats";
import { badPeriod, delta, parseGeo, periodOf, periodTitle, shiftPeriod } from "../webapp/src/lib/stats";
import { bookingBody, createTestApi, H, kyiv, makeMember, NOW, OKSANA, productionSalon, SVC } from "./helpers/api";

const tz = "Europe/Kyiv";
const CUT = { id: "cut", name: { uk: "Стрижка", en: "Haircut" } };
const DYE = { id: "dye", name: { uk: "Фарбування", en: "Coloring" } };

function b(at: string, status: BookingStatus, uah: number, over: Partial<StatsBookingInput> = {}): StatsBookingInput {
  const [date, hhmm] = at.split(" ") as [string, string];
  const startAt = kyiv(date, hhmm);
  return { masterId: "m1", startAt, endAt: startAt + H, status, holdUntil: null, totalMinor: uah * 100, paidMinor: 0, services: [CUT], ...over };
}

/** Wednesday 2026-12-16, 12:00. */
const now = kyiv("2026-12-16", "12:00");

describe("ST-01: figures", () => {
  const week = [
    b("2026-12-14 10:00", "completed", 500),
    b("2026-12-14 12:00", "completed", 900, { paidMinor: 27000, services: [CUT, DYE] }),
    b("2026-12-15 10:00", "no_show", 700),
    b("2026-12-15 15:00", "confirmed", 600), // over, nobody marked it
    b("2026-12-17 10:00", "confirmed", 1000, { paidMinor: 100000, services: [DYE] }),
    b("2026-12-17 12:00", "cancelled_client", 400, { paidMinor: 12000 }), // late: the deposit stays
    b("2026-12-18 10:00", "cancelled_salon", 400),
    b("2026-12-18 12:00", "expired", 300),
    b("2026-12-18 14:00", "pending_payment", 300, { holdUntil: now - 1 }), // the hold is over
  ];

  it("matches the manual calculation", () => {
    expect(figures(week, [5, 4, 4], now)).toEqual({
      bookings: 5, // 2 completed + no-show + 2 confirmed
      // online 270 + 1000 + 120 = 1390; due: 500 + (900 − 270) + 600 + 0 = 1730
      revenueMinor: 312000,
      paidMinor: 139000,
      avgCheckMinor: 75000, // (500 + 900 + 600 + 1000) / 4
      cancelPct: 29, // 2 of 7
      noShowPct: 25, // 1 of the 4 visits that are over
      rating: 4.3, // 13 / 3
    });
  });

  it("an empty period has zeros and «nothing to count from», never NaN", () => {
    expect(figures([], [], now)).toEqual({ bookings: 0, revenueMinor: 0, paidMinor: 0, avgCheckMinor: null, cancelPct: null, noShowPct: null, rating: null });
  });

  it("ST-02: visits per day, days without visits included", () => {
    expect(dailyCounts(week, "2026-12-14", "2026-12-20", tz, now).map((d) => d.count)).toEqual([2, 2, 0, 1, 0, 0, 0]);
  });

  it("ST-02: a visit at 23:30 belongs to its local day, also across the clock change", () => {
    // 2026-10-25: Kyiv goes from UTC+3 to UTC+2.
    const late = (utc: number) => ({ ...b("2026-12-14 10:00", "completed", 1), startAt: utc, endAt: utc + H });
    const list = [late(Date.UTC(2026, 9, 24, 20, 30)), late(Date.UTC(2026, 9, 25, 21, 30))]; // 23:30 local both
    expect(dailyCounts(list, "2026-10-24", "2026-10-26", tz, now).map((d) => d.count)).toEqual([1, 1, 0]);
  });

  it("ST-03: top services by visits, share of all visits, five at most", () => {
    expect(topServices(week, now)).toEqual([
      { ...CUT, count: 4, pct: 80 },
      { ...DYE, count: 2, pct: 40 },
    ]);
    const many = Array.from({ length: 7 }, (_, i) => b("2026-12-14 10:00", "completed", 1, { services: [{ id: `s${i}`, name: CUT.name }] }));
    expect(topServices(many, now)).toHaveLength(5);
  });
});

describe("ST-04: load of a master", () => {
  const hours = [0, 1, 2, 3, 4].map((weekday) => ({ masterId: "m1", weekday, startMin: 600, endMin: 1080 })); // 10–18
  const breaks = [0, 1, 2, 3, 4].map((weekday) => ({ masterId: "m1", weekday, startMin: 780, endMin: 840 })); // 13–14

  it("hours − breaks − time off", () => {
    const w = { hours, breaks, timeOff: [] };
    expect(workMinutes("m1", "2026-12-14", "2026-12-20", tz, w)).toBe(5 * 7 * 60);
    // Friday off entirely, Thursday closed 12:00–15:00 (2 h of work, 1 h is the break).
    const timeOff = [
      { masterId: "m1", startAt: kyiv("2026-12-18", "00:00"), endAt: kyiv("2026-12-19", "00:00") },
      { masterId: "m1", startAt: kyiv("2026-12-17", "12:00"), endAt: kyiv("2026-12-17", "15:00") },
      { masterId: "m2", startAt: kyiv("2026-12-14", "00:00"), endAt: kyiv("2026-12-20", "00:00") },
    ];
    expect(workMinutes("m1", "2026-12-14", "2026-12-20", tz, { hours, breaks, timeOff })).toBe((4 * 7 - 2) * 60);
  });

  it("booked share: cancelled visits free the time; never over 100", () => {
    const list = [b("2026-12-14 10:00", "completed", 1), b("2026-12-14 11:00", "no_show", 1), b("2026-12-14 12:00", "cancelled_client", 1), b("2026-12-14 12:00", "confirmed", 1, { masterId: "m2" })];
    expect(loadPct(list, "m1", 7 * 60, now)).toBe(29); // 2 of 7 hours
    expect(loadPct(list, "m1", 60, now)).toBe(100);
    expect(loadPct(list, "m1", 0, now)).toBe(100);
    expect(loadPct([], "m1", 0, now)).toBe(0);
  });
});

describe("ST-05: the previous period", () => {
  it("week → week, whole month → whole month, other → as many days", () => {
    expect(previousPeriod("2026-12-14", "2026-12-20")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(previousPeriod("2026-12-01", "2026-12-31")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(previousPeriod("2027-01-01", "2027-01-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(previousPeriod("2026-12-01", "2026-12-10")).toEqual({ from: "2026-11-21", to: "2026-11-30" });
    expect(previousPeriod("2026-12-15", "2026-12-15")).toEqual({ from: "2026-12-14", to: "2026-12-14" });
  });
});

describe("ST-06: GET /api/admin/stats", () => {
  it("splits the weeks, counts the review and the load; only for admins", async () => {
    const api = createTestApi({ MODE: "production" });
    const tid = (await productionSalon(api)).id;
    const ADMIN = { id: 301, first_name: "Адмін" };
    const ANNA = { id: 201, first_name: "Анна" };
    await makeMember(api, tid, ADMIN, "admin");
    const admin = api.as(ADMIN);
    const client = api.as(ANNA);
    const visit = async (startAt: number) => {
      const r = await client("POST", "/api/bookings", bookingBody(tid, startAt));
      expect(r.status).toBe(201);
      return r.body.booking.id as string;
    };
    const first = await visit(kyiv("2026-12-15", "11:00"));
    await visit(kyiv("2026-12-22", "11:00"));
    await visit(kyiv("2026-12-22", "15:00"));
    clock.now = () => kyiv("2026-12-22", "09:00");
    await admin("POST", `/api/admin/bookings/${first}/arrived`, { version: 1 });
    expect((await client("POST", `/api/bookings/${first}/review`, { rating: 5 })).status).toBeLessThan(300);

    const r = await admin("GET", "/api/admin/stats?from=2026-12-21&to=2026-12-27");
    expect(r.status).toBe(200);
    expect(r.body.current).toMatchObject({ bookings: 2, rating: 5, paidMinor: 0, cancelPct: 0, noShowPct: null });
    expect(r.body.previous).toMatchObject({ bookings: 1, rating: null });
    expect(r.body.current.revenueMinor).toBe(2 * r.body.previous.revenueMinor);
    expect(r.body.days.map((d: { count: number }) => d.count)).toEqual([0, 2, 0, 0, 0, 0, 0]);
    expect(r.body.topServices).toHaveLength(1);
    expect(r.body.topServices[0]).toMatchObject({ id: SVC(tid, "manicure-classic"), count: 2, pct: 100 });
    expect(r.body.masters[0]).toMatchObject({ id: OKSANA(tid) });
    expect(r.body.masters[0].loadPct).toBeGreaterThan(0);

    expect((await client("GET", "/api/admin/stats?from=2026-12-21&to=2026-12-27")).status).toBe(403);
    expect((await admin("GET", "/api/admin/stats?from=2026-12-21&to=2026-12-20")).status).toBe(422);
    expect((await admin("GET", "/api/admin/stats?from=2026-10-01&to=2026-12-20")).status).toBe(422);
    clock.now = () => NOW;
  });
});

describe("ST-07: periods and changes on the screen", () => {
  it("weeks and months, year border included", () => {
    expect(periodOf("week", "2026-12-20")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(periodOf("month", "2026-12-20")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodOf("month", "2028-02-03")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(shiftPeriod("month", "2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftPeriod("month", "2027-01-01", -1)).toBe("2026-12-01");
    expect(shiftPeriod("week", "2026-12-28", 1)).toBe("2027-01-04");
    expect(periodTitle("month", { from: "2026-12-01", to: "2026-12-31" }, "uk")).toBe("Грудень 2026");
    expect(badPeriod({ from: "2026-12-10", to: "2026-12-09" })).toBe(true);
    expect(badPeriod({ from: "", to: "2026-12-09" })).toBe(true);
    expect(badPeriod({ from: "2026-12-01", to: "2027-01-31" })).toBe(false); // 62 days
    expect(badPeriod({ from: "2026-12-01", to: "2027-02-01" })).toBe(true);
  });

  it("change in percent; nothing before → no change is shown", () => {
    expect([delta(112, 100), delta(92, 100), delta(100, 100), delta(5, 0), delta(null, 5)]).toEqual(["+12%", "−8%", "0%", null, null]);
  });

  it("coordinates copied from a map", () => {
    expect(parseGeo("50.4501, 30.5234")).toEqual({ lat: 50.4501, lng: 30.5234 });
    expect(parseGeo("(50.4501; -30.5)")).toEqual({ lat: 50.4501, lng: -30.5 });
    expect(parseGeo(" ")).toBeNull();
    expect([parseGeo("Київ"), parseGeo("95, 10"), parseGeo("50.45")]).toEqual([undefined, undefined, undefined]);
  });
});
