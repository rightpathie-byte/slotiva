import { tzOffset } from "@date-fns/tz";
import { describe, expect, it, vi } from "vitest";
import { addDays, dayRangeUtc, diffDays, hm, HOUR_MS, localDate, localDays, localToUtc, MINUTE_MS, minutesToHm, offsetMin, utcToLocal, weekday } from "../src/core/time";

const KYIV = "Europe/Kyiv";

describe("SL-16: the Kyiv clock without time zone data", () => {
  // Must stay first in this file: once anything has loaded the Kyiv data, the library keeps it and the spy sees nothing.
  it("Kyiv does not load the time zone data (over 10 ms of CPU in a fresh isolate), other zones do", () => {
    const zone = vi.spyOn(Intl, "DateTimeFormat");
    utcToLocal(Date.UTC(2026, 6, 15), KYIV);
    dayRangeUtc("2026-10-25", KYIV);
    expect(zone).not.toHaveBeenCalled();
    expect(offsetMin(Date.UTC(2026, 6, 15), "Europe/Warsaw")).toBe(120);
    expect(zone).toHaveBeenCalled();
    zone.mockRestore();
  });

  it("gives the same offsets as the time zone data, 1999–2039, to the minute around every change", () => {
    const different: string[] = [];
    const check = (ms: number) => {
      if (offsetMin(ms, KYIV) !== tzOffset(KYIV, new Date(ms))) different.push(new Date(ms).toISOString());
    };
    for (let ms = Date.UTC(1999, 0, 1); ms < Date.UTC(2040, 0, 1); ms += 6 * HOUR_MS) check(ms);
    for (let y = 2000; y <= 2037; y++)
      for (const month of [2, 9])
        for (let day = 25; day <= 31; day++) for (let m = -2; m <= 2; m++) check(Date.UTC(y, month, day, 1) + m * MINUTE_MS);
    expect(different).toEqual([]);
  });
});

describe("time", () => {
  it("localToUtc: Kyiv winter (+2) and summer (+3)", () => {
    expect(localToUtc("2026-12-16", hm("10:00"), KYIV)).toBe(Date.UTC(2026, 11, 16, 8, 0));
    expect(localToUtc("2026-07-15", hm("10:00"), KYIV)).toBe(Date.UTC(2026, 6, 15, 7, 0));
  });

  it("localToUtc: minute 1440 is the next local midnight", () => {
    expect(localToUtc("2026-12-16", 1440, KYIV)).toBe(localToUtc("2026-12-17", 0, KYIV));
  });

  it("utcToLocal round-trips and gives weekday 0 = Monday", () => {
    const ms = localToUtc("2026-12-14", hm("23:45"), KYIV);
    expect(utcToLocal(ms, KYIV)).toEqual({ date: "2026-12-14", minute: hm("23:45"), weekday: 0 });
    expect(localDate(Date.UTC(2026, 11, 14, 22, 30), KYIV)).toBe("2026-12-15"); // 00:30 local
  });

  it("DST days are 23 and 25 hours long in Kyiv", () => {
    const spring = dayRangeUtc("2026-03-29", KYIV);
    const autumn = dayRangeUtc("2026-10-25", KYIV);
    expect(spring.to - spring.from).toBe(23 * HOUR_MS);
    expect(autumn.to - autumn.from).toBe(25 * HOUR_MS);
    expect(dayRangeUtc("2026-12-16", KYIV).to - dayRangeUtc("2026-12-16", KYIV).from).toBe(24 * HOUR_MS);
  });

  it("E15: a wall time inside the spring gap maps one hour later; a repeated one maps to its later occurrence", () => {
    expect(localToUtc("2026-03-29", hm("03:30"), KYIV)).toBe(localToUtc("2026-03-29", hm("04:30"), KYIV));
    expect(localToUtc("2026-10-25", hm("03:30"), KYIV)).toBe(Date.UTC(2026, 9, 25, 1, 30));
  });

  it("calendar helpers", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-12-14", "2027-01-13")).toBe(30);
    expect(diffDays("2026-03-28", "2026-03-30")).toBe(2);
    expect(weekday("2026-12-14")).toBe(0);
    expect(weekday("2026-12-20")).toBe(6);
    expect(hm("09:30")).toBe(570);
    expect(hm("24:00")).toBe(1440);
    expect(() => hm("25:00")).toThrow();
    expect(minutesToHm(570)).toBe("09:30");
  });
});

describe("localDays", () => {
  it.each(["Europe/Kyiv", "Europe/Warsaw"])("%s: the same days as addDays + dayRangeUtc, clock changes included", (tz) => {
    for (const [from, to] of [["2026-03-27", "2026-04-01"], ["2026-10-23", "2026-10-28"], ["2026-12-30", "2027-01-02"]] as const) {
      const want = [];
      for (let d: string = from; d <= to; d = addDays(d, 1)) want.push({ date: d, weekday: weekday(d), ...dayRangeUtc(d, tz) });
      expect(localDays(from, to, tz)).toEqual(want);
    }
    expect(localDays("2026-12-02", "2026-12-01", tz)).toEqual([]);
  });
});
