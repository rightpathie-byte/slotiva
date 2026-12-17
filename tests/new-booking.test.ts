// S-ADM-NEW: the button always says what is missing (08-quality AD-12), and fields do not make iOS zoom (DS-05).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { swipeDir } from "../webapp/src/lib/swipe";
import type { SalonDto } from "../shared/types";
import { chosenParts, handParts, missingStep, type BookingForm } from "../webapp/src/lib/newBooking";

const full: BookingForm = { hasClient: true, adding: false, name: "", phone: "", services: 1, hasMaster: true, timeOk: true };

describe("AD-12: manual booking, the next step", () => {
  it("client and service chosen → asks for the master, then the time", () => {
    expect(missingStep({ ...full, hasMaster: false, timeOk: false })).toBe("master");
    expect(missingStep({ ...full, timeOk: false })).toBe("time");
    expect(missingStep(full)).toBeNull();
  });

  it("a new client needs a name and a phone", () => {
    const f = { ...full, hasClient: false };
    expect(missingStep(f)).toBe("client");
    expect(missingStep({ ...f, adding: true })).toBe("name");
    expect(missingStep({ ...f, adding: true, name: "Olha", phone: "12" })).toBe("phone");
    expect(missingStep({ ...f, adding: true, name: "Olha", phone: "050 111-22-33" })).toBeNull();
    expect(missingStep({ ...f, adding: true, name: "Olha", phone: "0501112233", services: 0 })).toBe("services");
  });
});

it("DS-05: text fields are at least 16 px", () => {
  const src = readFileSync("webapp/src/components/TextField.tsx", "utf8");
  expect(src).toContain("text-[16px]");
});

it("AD-13: only a clearly horizontal move changes the day", () => {
  expect(swipeDir(-60, 10)).toBe(1);
  expect(swipeDir(60, -20)).toBe(-1);
  expect(swipeDir(-30, 0)).toBeNull();
  expect(swipeDir(-60, 55)).toBeNull();
});

describe("AD-25: a visit to several masters by hand", () => {
  const masters = [
    { id: "o", serviceIds: ["nails", "polish"] },
    { id: "m", serviceIds: ["nails", "feet"] },
    { id: "a", serviceIds: ["hair"] },
  ];
  const salon = { masters } as unknown as SalonDto;
  const none = { masterId: null, startAt: null };
  const H = 3_600_000;

  it("a part for each master; a free window goes to the part its master does, only if it fits", () => {
    expect(handParts(salon, masters, ["nails", "hair"], "2026-12-18", none, () => true).map((p) => [p.services, p.master, p.startAt])).toEqual([[["nails"], "o", null], [["hair"], "a", null]]);
    const from = { masterId: "m", startAt: 10 * H };
    expect(handParts(salon, masters, ["nails", "hair"], "2026-12-18", from, () => true).map((p) => [p.master, p.startAt])).toEqual([["m", 10 * H], ["a", null]]);
    expect(handParts(salon, masters, ["nails", "hair"], "2026-12-18", from, () => false).map((p) => [p.master, p.startAt])).toEqual([["m", null], ["a", null]]);
  });

  it("ready only when every part has a time; in time order", () => {
    const list = handParts(salon, masters, ["nails", "hair"], "2026-12-18", { masterId: "o", startAt: 12 * H }, () => true);
    expect(chosenParts(list, () => 60)).toBeNull();
    const all = list.map((p) => ({ ...p, startAt: p.startAt ?? 10 * H }));
    expect(chosenParts(all, () => 60)?.map((p) => [p.master, p.startAt, p.endAt])).toEqual([["a", 10 * H, 11 * H], ["o", 12 * H, 13 * H]]);
  });
});
