// Schedule math of the admin screens (08-quality AD-09…AD-11): webapp/src/lib/schedule.ts.
import { describe, expect, it } from "vitest";
import type { AdminBookingDto, AdminScheduleDto } from "../shared/types";
import { blockLines, dayBookings, dayStats, freeWindows, gridBounds, horizonRanges, masterFocus, needAttention, shortName, tapZones, timeIssue, timelineBounds, timelineHourPx, timeOptions, todayView, weekStart } from "../webapp/src/lib/schedule";
import { kyiv } from "./helpers/api";

const TZ = "Europe/Kyiv";
const TUE = "2026-12-15";
const at = (hhmm: string) => kyiv(TUE, hhmm);

const booking = (id: string, from: string, to: string, over: Partial<AdminBookingDto> = {}): AdminBookingDto => ({
  id, synthetic: false, masterId: "a", clientId: "c", clientName: id, clientPhone: null, startAt: at(from), endAt: at(to),
  status: "confirmed", source: "phone", totalMinor: 50_000, prepayMinor: 0, version: 1, items: [], ...over,
});

const schedule = (over: Partial<AdminScheduleDto> = {}): AdminScheduleDto => ({
  from: TUE, to: TUE, bufferMin: 0, masters: [], timeOff: [],
  hours: [{ masterId: "a", weekday: 1, startMin: 600, endMin: 1140 }], // Tue 10–19
  breaks: [{ masterId: "a", weekday: 1, startMin: 840, endMin: 870 }], // 14:00–14:30
  bookings: [booking("Olha", "11:00", "12:00"), booking("gone", "16:00", "17:00", { status: "cancelled_client" })],
  ...over,
});

const span = (w: { startAt: number; endAt: number }) => [w.startAt, w.endAt];

describe("AD-09: the day", () => {
  it("cancelled visits are hidden; free windows = hours − breaks − visits − blocked time, from now on", () => {
    const s = schedule();
    expect(dayBookings(s.bookings, TUE, TZ).map((b) => b.id)).toEqual(["Olha"]);
    expect(freeWindows(s, "a", TUE, TZ, at("08:00")).map(span)).toEqual([[at("10:00"), at("11:00")], [at("12:00"), at("14:00")], [at("14:30"), at("19:00")]]);
    expect(freeWindows(s, "a", TUE, TZ, at("12:07"))[0]?.startAt).toBe(at("12:15"));
    const blocked = schedule({ timeOff: [{ id: "t", masterId: "a", startAt: at("14:30"), endAt: at("18:45"), kind: "blocked", note: null }] });
    expect(freeWindows(blocked, "a", TUE, TZ, at("12:00")).map(span)).toEqual([[at("12:00"), at("14:00")]]); // 18:45–19:00 is too short
  });

  it("stats: count, expected money without no-shows, load of working time", () => {
    const s = schedule({ bookings: [booking("x", "10:00", "12:00"), booking("y", "12:00", "13:00", { status: "no_show" })] });
    expect(dayStats(s, ["a"], TUE, TZ)).toEqual({ count: 2, revenueMinor: 50_000, loadPct: 35 }); // 3 h of 8.5 h
    expect(dayStats(s, ["a"], "2026-12-16", TZ)).toEqual({ count: 0, revenueMinor: 0, loadPct: 0 });
  });
});

describe("AD-10: times the admin may pick", () => {
  const q = { masterId: "a", date: TUE, tz: TZ, durationMin: 60 };
  it("busy times stay listed with the other client, times out of hours and in the past do not", () => {
    const s = schedule();
    const list = timeOptions(s, q, at("10:30"));
    expect(list[0]).toMatchObject({ startAt: at("10:30"), busy: { id: "Olha" } });
    expect(list.find((o) => o.startAt === at("12:00"))?.busy).toBeNull();
    expect(list.some((o) => o.startAt === at("13:15"))).toBe(false); // would run into the break
    expect(list.at(-1)?.startAt).toBe(at("18:00"));
  });

  it("a moved booking does not block itself; the buffer counts", () => {
    expect(timeIssue(schedule(), { ...q, ignoreId: "Olha" }, at("11:30"))).toBeNull();
    expect(timeIssue(schedule({ bufferMin: 15 }), q, at("12:00"))).toMatchObject({ code: "OVERLAP" });
    expect(timeIssue(schedule(), q, at("09:00"))).toEqual({ code: "OUT_OF_HOURS" });
  });
});

describe("AD-11: grid and week", () => {
  it("whole hours around the working day, stretched by a visit outside it", () => {
    expect(gridBounds(schedule(), ["a"], TUE, TZ)).toEqual({ from: 600, to: 1140 });
    expect(gridBounds(schedule({ bookings: [booking("early", "08:30", "09:00")] }), ["a"], TUE, TZ)).toEqual({ from: 480, to: 1140 });
    expect(gridBounds(schedule({ hours: [], bookings: [] }), ["a"], TUE, TZ)).toEqual({ from: 540, to: 1080 });
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });
});

describe("GR-01: a block of the grid never cuts a line in half", () => {
  it("every line that is shown fits the height", () => {
    for (let px = 22; px < 400; px++) {
      const l = blockLines(px);
      const lines = l.name + (l.time ? 1 : 0) + l.service;
      expect(lines === 1 ? 16 : lines * 16 + 10, String(px)).toBeLessThanOrEqual(px);
    }
  });
  it("half an hour shows the name and the time, an hour the service too", () => {
    expect(blockLines(46)).toEqual({ name: 1, time: true, service: 0 });
    expect(blockLines(94)).toEqual({ name: 2, time: true, service: 2 });
  });
  it("short name", () => {
    expect(shortName("Олександра  Вишневецька")).toBe("Олександра В.");
    expect(shortName("Test")).toBe("Test");
  });
});

describe("AD-23: the first screen of the admin", () => {
  const ids = (list: { id: string }[]) => list.map((b) => b.id);
  const s = schedule({
    bookings: [
      booking("done", "10:00", "11:00", { status: "completed" }),
      booking("now", "11:00", "12:00"),
      booking("late", "16:00", "17:00"),
      booking("soon", "12:00", "13:00"),
      booking("gone", "15:00", "16:00", { status: "cancelled_client" }),
      booking("other", "11:00", "12:00", { masterId: "b" }),
    ],
  });

  it("now, next by time, the nearest free window of each master", () => {
    const v = todayView(s, ["a"], TUE, TZ, at("11:20"));
    expect(ids(v.current)).toEqual(["now"]);
    expect(ids(v.next)).toEqual(["soon", "late"]);
    expect(v.free.map(span)).toEqual([[at("13:00"), at("14:00")]]);
    expect(ids(todayView(s, ["a", "b"], TUE, TZ, at("11:20")).current)).toEqual(["now", "other"]);
  });

  it("a visit that ends right now is over, one that starts right now is on", () => {
    const v = todayView(s, ["a"], TUE, TZ, at("12:00"));
    expect(ids(v.current)).toEqual(["soon"]);
    expect(ids(v.next)).toEqual(["late"]);
  });

  it("no-shows are not «now»", () => {
    expect(todayView(schedule({ bookings: [booking("x", "11:00", "12:00", { status: "no_show" })] }), ["a"], TUE, TZ, at("11:20")).current).toEqual([]);
  });

  it("waiting: approvals first, then payments, nothing from the past", () => {
    const list = [
      booking("pay", "12:00", "13:00", { status: "pending_payment" }),
      booking("ask-late", "17:00", "18:00", { status: "pending_approval" }),
      booking("ask", "14:30", "15:00", { status: "pending_approval" }),
      booking("past", "10:00", "11:00", { status: "pending_approval" }),
      booking("fine", "15:00", "16:00"),
    ];
    expect(ids(needAttention(list, at("11:00")))).toEqual(["ask", "ask-late", "pay"]);
  });

  it("the horizon is read in ranges of at most 31 days, without gaps", () => {
    expect(horizonRanges("2026-12-15", 30)).toEqual([{ from: "2026-12-15", to: "2027-01-14" }]);
    expect(horizonRanges("2026-12-15", 90)).toEqual([
      { from: "2026-12-15", to: "2027-01-14" },
      { from: "2027-01-15", to: "2027-02-14" },
      { from: "2027-02-15", to: "2027-03-15" },
    ]);
  });
});

describe("MS-01: the master's day", () => {
  it("the card shows the visit going on, then the next one; a marked visit gives way", () => {
    const day = [booking("a", "10:00", "11:00"), booking("b", "11:00", "12:00"), booking("c", "15:00", "16:00")];
    expect(masterFocus(day, at("10:20"))?.id).toBe("a");
    expect(masterFocus(day, at("11:00"))?.id).toBe("b");
    expect(masterFocus(day, at("12:30"))?.id).toBe("c");
    expect(masterFocus(day, at("16:00"))).toBeNull();
    expect(masterFocus([{ ...day[0]!, status: "completed" }, day[1]!], at("10:20"))?.id).toBe("b");
  });

  it("whole hours around the visits and the present moment, without a long empty morning", () => {
    const day = [booking("a", "10:30", "11:15"), booking("b", "16:00", "17:00")];
    expect(timelineBounds(day, TZ, null)).toEqual({ from: 600, to: 1020 });
    expect(timelineBounds(day, TZ, 9 * 60 + 20)).toEqual({ from: 540, to: 1020 });
    expect(timelineBounds(day, TZ, 6 * 60)).toEqual({ from: 480, to: 1020 });
    expect(timelineBounds(day, TZ, 18 * 60 + 10)).toEqual({ from: 600, to: 1140 });
    expect(timelineBounds([booking("late", "23:00", "23:59")], TZ, null)).toEqual({ from: 1380, to: 1440 });
  });

  it("a short visit is at least 44 px for a finger: free time around it counts, neighbours make the day taller", () => {
    const px = (list: { startAt: number; endAt: number }[]) => timelineHourPx(list, TZ);
    expect(px([booking("a", "10:00", "11:00")])).toBe(96);
    expect(px([booking("a", "10:00", "10:15"), booking("b", "12:00", "13:00")])).toBe(132);
    const tight = [booking("a", "10:00", "10:15"), booking("b", "10:15", "10:30"), booking("c", "10:30", "10:45")];
    expect(px(tight)).toBe(176);
    expect(tapZones([booking("a", "10:00", "10:15"), booking("b", "10:45", "11:00")], TZ)).toEqual([
      { start: 585, end: 630 },
      { start: 630, end: 675 },
    ]);
  });
});
