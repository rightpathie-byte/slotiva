// S-ADM-NEW: the button always says what is missing (08-quality AD-12), and fields do not make iOS zoom (DS-05).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { swipeDir } from "../webapp/src/lib/swipe";
import { missingStep, type BookingForm } from "../webapp/src/lib/newBooking";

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
