// Mini App helpers for a visit to several masters (decision 113): webapp/src/lib/visit.ts.
import { describe, expect, it } from "vitest";
import type { BookingDto, SalonDto } from "../shared/types";
import { localToUtc, hm } from "../src/core/time";
import { days, emptyParts, firstDay, groupVisits, meets, needsSplit, span, splitServices, visitOf, visitWhen } from "../webapp/src/lib/visit";

const TZ = "Europe/Kyiv";
const at = (date: string, clock: string) => localToUtc(date, hm(clock), TZ);
const b = (id: string, groupId: string | null) => ({ id, groupId }) as BookingDto;
const salon = {
  masters: [
    { id: "oksana", serviceIds: ["nails", "pedicure"] },
    { id: "vika", serviceIds: ["brows"] },
    { id: "alina", serviceIds: ["hair"] },
  ],
  services: ["nails", "pedicure", "brows", "hair", "nobody"].map((id) => ({ id })),
} as unknown as SalonDto;

describe("Visit to several masters in the Mini App", () => {
  it("MV-30: bookings of one visit stay together, the others are on their own", () => {
    const list = [b("a", "g"), b("x", null), b("c", "g"), b("y", null)];
    expect(groupVisits(list).map((g) => g.map((x) => x.id))).toEqual([["a", "c"], ["x"], ["y"]]);
    expect(visitOf(list, "c").map((x) => x.id)).toEqual(["a", "c"]);
    expect(visitOf(undefined, "c")).toEqual([]);
  });

  it("MV-31: split only when nobody does everything and each service has someone", () => {
    expect(needsSplit(salon, ["nails"])).toBe(false);
    expect(needsSplit(salon, ["nails", "pedicure"])).toBe(false);
    expect(needsSplit(salon, ["nails", "hair"])).toBe(true);
    expect(needsSplit(salon, ["nails", "nobody"])).toBe(false);
  });

  it("MV-31: services one master can do together are one part", () => {
    expect(splitServices(salon, ["brows", "nails", "pedicure"])).toEqual([["nails", "pedicure"], ["brows"]]);
    expect(emptyParts(salon, ["nails", "hair"])).toEqual([
      { bookingId: null, services: ["nails"], master: "any", startAt: null },
      { bookingId: null, services: ["hair"], master: "any", startAt: null },
    ]);
  });

  it("MV-32: «when» — one day with its hours, several days by their dates", () => {
    const one = [
      { startAt: at("2026-12-16", "11:00"), endAt: at("2026-12-16", "12:30") },
      { startAt: at("2026-12-16", "12:45"), endAt: at("2026-12-16", "14:00") },
    ];
    const two = [...one, { startAt: at("2026-12-19", "10:00"), endAt: at("2026-12-19", "11:00") }];
    expect(visitWhen(one, TZ, "uk")).toContain("11:00–14:00");
    expect(visitWhen(two, TZ, "uk").split(" · ")).toHaveLength(2);
    expect(visitWhen([], TZ, "uk")).toBe("");
    expect(days(two, TZ)).toEqual(["2026-12-16", "2026-12-19"]);
    expect(span(firstDay(two, TZ))).toEqual({ startAt: at("2026-12-16", "11:00"), endAt: at("2026-12-16", "14:00") });
  });

  it("MV-33: back to back is fine, an overlap is not", () => {
    expect(meets({ startAt: 0, endAt: 10 }, { startAt: 10, endAt: 20 })).toBe(false);
    expect(meets({ startAt: 0, endAt: 11 }, { startAt: 10, endAt: 20 })).toBe(true);
  });
});
