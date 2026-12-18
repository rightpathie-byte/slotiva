// TX-04 (08-quality §2.9): Mini App formats for uk-UA and en-US (04-flows §0), always in the salon's zone.
import { afterEach, describe, expect, it } from "vitest";
import { dateFull, dateShortOf, deviceTime, deviceTzDiffers, duration, monthTitle, price, rating, slotLabel, time, timeRange, tzCity } from "../webapp/src/lib/format";
import { pluralForm } from "../webapp/src/texts/plural";
import { kyiv } from "./helpers/api";

const tz = "Europe/Kyiv";
const nb = (s: string) => s.replace(/ /g, " ");

describe("TX-04: Mini App formats", () => {
  it("price", () => {
    expect(nb(price(45_000, "uk"))).toBe("450 грн");
    expect(nb(price(110_000, "uk"))).toBe("1 100 грн");
    expect(nb(price(45_000, "en"))).toBe("450 UAH");
    expect(nb(price(110_000, "en"))).toBe("1,100 UAH");
    expect(nb(price(45_050, "uk"))).toBe("450,50 грн");
  });

  it("duration", () => {
    expect(nb(duration(90, "uk"))).toBe("1 год 30 хв");
    expect(nb(duration(45, "uk"))).toBe("45 хв");
    expect(nb(duration(120, "uk"))).toBe("2 год");
    expect(nb(duration(90, "en"))).toBe("1 h 30 min");
    expect(nb(duration(45, "en"))).toBe("45 min");
  });

  it("dates and time in the salon's zone", () => {
    const at = kyiv("2026-12-18", "14:30");
    expect(dateShortOf("2026-12-18", "uk")).toBe("пт, 18 груд");
    expect(dateShortOf("2026-12-18", "en")).toBe("Fri, Dec 18");
    expect(dateFull(at, tz, "uk")).toBe("п'ятниця, 18 грудня");
    expect(dateFull(at, tz, "en")).toBe("Friday, December 18");
    expect(time(at, tz, "uk")).toBe("14:30");
    expect(time(at, tz, "en")).toBe("2:30 PM");
    expect(timeRange(at, kyiv("2026-12-18", "16:00"), tz, "uk")).toBe("14:30–16:00");
    expect(timeRange(at, kyiv("2026-12-18", "16:00"), tz, "en")).toBe("2:30–4:00 PM");
    expect(timeRange(kyiv("2026-12-18", "11:30"), kyiv("2026-12-18", "13:00"), tz, "en")).toBe("11:30 AM–1:00 PM");
    expect(monthTitle("2026-12-18", "uk")).toBe("Грудень");
    expect(monthTitle("2026-12-18", "en")).toBe("December");
  });

  it("relative days on quick slots", () => {
    const now = kyiv("2026-12-18", "09:00");
    expect(slotLabel(kyiv("2026-12-18", "17:00"), tz, "uk", now)).toBe("Сьогодні, 17:00");
    expect(slotLabel(kyiv("2026-12-19", "10:30"), tz, "en", now)).toBe("Tomorrow, 10:30 AM");
    expect(slotLabel(kyiv("2026-12-21", "10:30"), tz, "uk", now)).toBe("пн, 21 груд, 10:30");
  });

  it("rating, city, plurals", () => {
    expect(rating(4.86, "uk")).toBe("4,9");
    expect(rating(4.86, "en")).toBe("4.9");
    expect(tzCity(tz, "uk")).toBe("Києвом");
    expect(tzCity("America/New_York", "en")).toBe("New York");
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => pluralForm("uk", n))).toEqual(["one", "few", "many", "many", "one", "few", "many"]);
    expect([1, 2].map((n) => pluralForm("en", n))).toEqual(["one", "many"]);
  });
});

describe("E6: a client in another time zone", () => {
  const home = process.env.TZ;
  afterEach(() => {
    if (home === undefined) delete process.env.TZ;
    else process.env.TZ = home;
  });

  it("the note above the times shows only when the phone's clock differs from the salon's", () => {
    const now = kyiv("2026-12-18", "14:30");
    process.env.TZ = "Europe/Warsaw";
    expect(deviceTzDiffers(tz, now)).toBe(true);
    expect(deviceTime("uk", now)).toBe("13:30");
    expect(deviceTime("en", now)).toBe("1:30 PM");
    process.env.TZ = "Europe/Kyiv";
    expect(deviceTzDiffers(tz, now)).toBe(false);
    process.env.TZ = "Europe/Helsinki"; // another zone, the same time: nothing to warn about
    expect(deviceTzDiffers(tz, now)).toBe(false);
  });

  it("the times themselves stay in the salon's zone", () => {
    process.env.TZ = "America/New_York";
    expect(time(kyiv("2026-12-18", "14:30"), tz, "uk")).toBe("14:30");
    expect(tzCity(tz, "uk")).toBe("Києвом");
    expect(tzCity(tz, "en")).toBe("Kyiv");
  });
});
