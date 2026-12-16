// TP-01…05 (08-quality §2): three suggested times on the home screen and S-TIME (decision 104).
import { describe, expect, it } from "vitest";
import type { AvailabilityDayDto, DaySlotsDto, SlotDto } from "../shared/types";
import { localToUtc } from "../src/core/time";
import { pickTips, tipDays } from "../webapp/src/lib/tips";

const TZ = "Europe/Kyiv";
const slot = (date: string, hhmm: string): SlotDto => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return { startAt: localToUtc(date, h * 60 + m, TZ), masterId: "m1" } as unknown as SlotDto;
};
const day = (date: string, times: string[]): DaySlotsDto => ({ morning: times.filter((t) => t < "12:00").map((t) => slot(date, t)), afternoon: times.filter((t) => t >= "12:00").map((t) => slot(date, t)), evening: [] }) as unknown as DaySlotsDto;
const free = (...dates: string[]) => dates.map((date) => ({ date, free: 3 })) as AvailabilityDayDto[];

// 2026-12-17 is a Thursday.
const THU = "2026-12-17";
const FRI = "2026-12-18";
const SAT = "2026-12-19";
const MON = "2026-12-21";

describe("suggested times", () => {
  it("TP-01: earliest, after lunch the same day, the middle of the weekend day", () => {
    const want = tipDays(free(THU, FRI, SAT));
    expect(want).toEqual({ first: THU, second: FRI, weekend: { date: SAT, kind: "weekend" } });
    const tips = pickTips(want, { first: day(THU, ["10:00", "12:30", "15:15"]), second: day(FRI, ["13:00"]), weekend: day(SAT, ["09:00", "11:30", "17:00"]) }, TZ);
    expect(tips).toEqual([
      { kind: "early", slot: slot(THU, "10:00") },
      { kind: "afternoon", slot: slot(THU, "15:15") },
      { kind: "weekend", slot: slot(SAT, "11:30") },
    ]);
  });

  it("TP-02: no afternoon left → the next free day's one", () => {
    const tips = pickTips(tipDays(free(THU, FRI)), { first: day(THU, ["10:00"]), second: day(FRI, ["09:00", "14:00"]) }, TZ);
    expect(tips.map((x) => [x.kind, x.slot.startAt])).toEqual([["early", slot(THU, "10:00").startAt], ["afternoon", slot(FRI, "14:00").startAt]]);
  });

  it("TP-03: nobody works at the weekend → next week", () => {
    const want = tipDays(free(THU, FRI, MON));
    expect(want.weekend).toEqual({ date: MON, kind: "next_week" });
    expect(pickTips(want, { first: day(THU, ["10:00"]), weekend: day(MON, ["09:00", "12:00"]) }, TZ)[1]).toEqual({ kind: "next_week", slot: slot(MON, "09:00") });
  });

  it("TP-03: «next week» is counted from today, not from the first free day", () => {
    const days = [{ date: THU, free: 0 }, ...free("2026-12-22", "2026-12-25", "2027-01-05")] as AvailabilityDayDto[];
    expect(tipDays(days).weekend).toEqual({ date: "2026-12-25", kind: "next_week" });
    expect(tipDays([{ date: THU, free: 0 }, ...free("2026-12-22", "2027-01-05")] as AvailabilityDayDto[]).weekend).toBeNull();
  });

  it("TP-04: the same time is never offered twice", () => {
    // The second free day is the weekend itself.
    const want = tipDays(free(FRI, SAT));
    const tips = pickTips(want, { first: day(FRI, ["10:00"]), second: day(SAT, ["13:00"]), weekend: day(SAT, ["13:00"]) }, TZ);
    expect(new Set(tips.map((x) => x.slot.startAt)).size).toBe(tips.length);
  });

  it("TP-05: nothing free → no tips", () => {
    const want = tipDays([{ date: THU, free: 0 }] as AvailabilityDayDto[]);
    expect(want.first).toBeNull();
    expect(pickTips(want, {}, TZ)).toEqual([]);
  });
});
