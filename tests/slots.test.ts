import { describe, expect, it } from "vitest";
import { busyFromBookings, computeSlots, orderMastersForAny, type SlotInput, type SlotMaster } from "../src/core/slots";
import { totals } from "../src/core/pricing";
import { addDays, hm, localToUtc, MINUTE_MS, utcToLocal } from "../src/core/time";

const KYIV = "Europe/Kyiv";
const DAY = "2026-12-16"; // Wednesday
const at = (time: string, date = DAY, tz = KYIV) => localToUtc(date, hm(time), tz);
const local = (ms: number, tz = KYIV) => {
  const m = utcToLocal(ms, tz).minute;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function master(over: Partial<SlotMaster> = {}): SlotMaster {
  return {
    id: "m1",
    hours: [{ startMin: hm("10:00"), endMin: hm("19:00") }],
    breaks: [],
    timeOff: [],
    busy: [],
    bookingsToday: 0,
    sort: 0,
    ...over,
  };
}

function input(over: Partial<SlotInput> = {}): SlotInput {
  return {
    date: DAY,
    tz: KYIV,
    now: at("09:00", "2026-12-15"),
    durationMin: 60,
    rules: { stepMin: 15, bufferMin: 0, minLeadMin: 60, horizonDays: 30 },
    masters: [master()],
    ...over,
  };
}

const times = (inp: SlotInput) => computeSlots(inp).map((s) => local(s.startAt, inp.tz));

describe("computeSlots", () => {
  it("SL-01: ordinary day 10:00–19:00, 60 min, step 15", () => {
    const t = times(input());
    expect(t[0]).toBe("10:00");
    expect(t.at(-1)).toBe("18:00");
    expect(t).toHaveLength(33);
    expect(t[1]).toBe("10:15");
  });

  it("SL-02: a service does not cross the 13:00–14:00 break", () => {
    const t = times(input({ masters: [master({ breaks: [{ startMin: hm("13:00"), endMin: hm("14:00") }] })] }));
    expect(t).toContain("12:00");
    expect(t).not.toContain("12:15");
    expect(t).not.toContain("12:30");
    expect(t).not.toContain("13:00");
    expect(t).toContain("14:00");
  });

  it("SL-03: buffer 15 min after and before a booking", () => {
    const rules = { stepMin: 15, bufferMin: 15, minLeadMin: 60, horizonDays: 30 };
    const after = times(input({ rules, masters: [master({ busy: [{ startAt: at("10:00"), endAt: at("11:00") }] })] }));
    expect(after[0]).toBe("11:15");
    expect(after).not.toContain("11:00");

    const before = times(input({ rules, masters: [master({ busy: [{ startAt: at("12:00"), endAt: at("13:00") }] })] }));
    expect(before.filter((x) => x < "12:00").at(-1)).toBe("10:45");
    expect(before).not.toContain("11:00");
    expect(before).toContain("13:15");
    expect(before).not.toContain("13:00");
  });

  it("SL-03: without buffer, back-to-back is allowed (OV-02 at slot level)", () => {
    const t = times(input({ masters: [master({ busy: [{ startAt: at("10:00"), endAt: at("11:00") }] })] }));
    expect(t[0]).toBe("11:00");
  });

  it("SL-04: end of day — 90 min with the day ending at 19:00 → last slot 17:30", () => {
    expect(times(input({ durationMin: 90 })).at(-1)).toBe("17:30");
  });

  it("SL-05: minimum lead 60 min — now 14:10 → first slot 15:15 (on the grid)", () => {
    expect(times(input({ now: at("14:10") }))[0]).toBe("15:15");
  });

  it("SL-05: lead time exactly on the grid keeps that slot", () => {
    expect(times(input({ now: at("14:00") }))[0]).toBe("15:00");
  });

  it("SL-06: horizon 30 days; past dates are empty", () => {
    const now = at("09:00", "2026-12-15");
    expect(computeSlots(input({ now, date: addDays("2026-12-15", 31) }))).toEqual([]);
    expect(computeSlots(input({ now, date: addDays("2026-12-15", 30) })).length).toBeGreaterThan(0);
    expect(computeSlots(input({ now, date: "2026-12-14" }))).toEqual([]);
  });

  it("SL-07: time off removes the slots it covers", () => {
    const t = times(input({ masters: [master({ timeOff: [{ startAt: at("12:00"), endAt: at("15:00") }] })] }));
    expect(t).toContain("11:00");
    expect(t).not.toContain("11:15");
    expect(t).not.toContain("14:45");
    expect(t).toContain("15:00");

    const whole = times(input({ masters: [master({ timeOff: [{ startAt: at("00:00"), endAt: at("00:00", addDays(DAY, 1)) }] })] }));
    expect(whole).toEqual([]);
  });

  it("SL-08: several services — durations add up (60 + 45 = 105 min)", () => {
    const { durationMin } = totals([
      { priceMinor: 50000, durationMin: 60 },
      { priceMinor: 30000, durationMin: 45 },
    ]);
    expect(durationMin).toBe(105);
    expect(times(input({ durationMin })).at(-1)).toBe("17:15");
  });

  it("SL-09: any master — slots are merged, masterIds lists every free master", () => {
    const a = master({ id: "a", hours: [{ startMin: hm("10:00"), endMin: hm("14:00") }], bookingsToday: 3, sort: 0 });
    const b = master({ id: "b", hours: [{ startMin: hm("12:00"), endMin: hm("19:00") }], bookingsToday: 1, sort: 1 });
    const slots = computeSlots(input({ masters: [a, b] }));
    const byTime = new Map(slots.map((s) => [local(s.startAt), s.masterIds]));
    expect(byTime.get("10:00")).toEqual(["a"]);
    expect(byTime.get("12:00")).toEqual(["a", "b"]);
    expect(byTime.get("18:00")).toEqual(["b"]);
    expect(slots.map((s) => s.startAt)).toEqual([...slots.map((s) => s.startAt)].sort((x, y) => x - y));

    expect(orderMastersForAny(["a", "b"], [a, b])).toEqual(["b", "a"]);
    const tie = [
      { id: "x", bookingsToday: 2, sort: 5 },
      { id: "y", bookingsToday: 2, sort: 1 },
    ];
    expect(orderMastersForAny(["x", "y"], tie)).toEqual(["y", "x"]);
  });

  it("SL-10: pending_payment with an expired hold does not take time", () => {
    const now = at("09:00", "2026-12-15");
    const busy = busyFromBookings(
      [
        { startAt: at("10:00"), endAt: at("11:00"), status: "pending_payment", holdUntil: now - 1 },
        { startAt: at("12:00"), endAt: at("13:00"), status: "pending_payment", holdUntil: now + 15 * MINUTE_MS },
        { startAt: at("14:00"), endAt: at("15:00"), status: "cancelled_client", holdUntil: null },
        { startAt: at("16:00"), endAt: at("17:00"), status: "confirmed", holdUntil: null },
        { startAt: at("17:00"), endAt: at("18:00"), status: "pending_approval", holdUntil: null },
      ],
      now,
    );
    expect(busy.map((b) => local(b.startAt))).toEqual(["12:00", "16:00", "17:00"]);
    const t = times(input({ now, masters: [master({ busy })] }));
    expect(t).toContain("10:00");
    expect(t).not.toContain("12:00");
    expect(t).toContain("14:00");
  });

  it("SL-11: spring DST in Kyiv (29 Mar 2026) — no 03:00–03:59, real durations", () => {
    const date = "2026-03-29";
    const inp = input({
      date,
      now: at("09:00", "2026-03-20"),
      masters: [master({ hours: [{ startMin: 0, endMin: hm("24:00") }] })],
    });
    const slots = computeSlots(inp);
    const t = slots.map((s) => local(s.startAt));
    expect(t.some((x) => x.startsWith("03:"))).toBe(false);
    expect(t).toContain("02:45");
    expect(t).toContain("04:00");
    // 23-hour day: (23 h − 60 min) / 15 + 1 starts.
    expect(slots).toHaveLength((23 * 60 - 60) / 15 + 1);
    // 02:30 + 60 real minutes ends at 04:30 on the wall clock.
    const s0230 = slots.find((s) => local(s.startAt) === "02:30");
    expect(s0230).toBeDefined();
    expect(local(s0230!.startAt + 60 * MINUTE_MS)).toBe("04:30");
    // Neighbouring slots are 15 real minutes apart, also across the jump.
    const s0245 = slots.find((s) => local(s.startAt) === "02:45")!;
    const s0400 = slots.find((s) => local(s.startAt) === "04:00")!;
    expect(s0400.startAt - s0245.startAt).toBe(15 * MINUTE_MS);
  });

  it("SL-11: spring DST does not move an ordinary 10:00–19:00 day", () => {
    const inp = input({ date: "2026-03-29", now: at("09:00", "2026-03-20") });
    const t = times(inp);
    expect(t[0]).toBe("10:00");
    expect(t.at(-1)).toBe("18:00");
    expect(t).toHaveLength(33);
  });

  it("SL-12: autumn DST in Kyiv (25 Oct 2026) — 03:00 is not duplicated", () => {
    const date = "2026-10-25";
    const slots = computeSlots(
      input({ date, now: at("09:00", "2026-10-20"), masters: [master({ hours: [{ startMin: 0, endMin: hm("24:00") }] })] }),
    );
    const t = slots.map((s) => local(s.startAt));
    expect(new Set(t).size).toBe(t.length);
    expect(t.filter((x) => x.startsWith("03:"))).toEqual(["03:00", "03:15", "03:30", "03:45"]);
    // 25-hour day: (25 h − 60 min) / 15 + 1 starts, minus the 4 repeated wall times.
    expect(slots).toHaveLength((25 * 60 - 60) / 15 + 1 - 4);
    expect(t.at(-1)).toBe("23:00");
  });

  it("SL-12: autumn DST does not move an ordinary 10:00–19:00 day", () => {
    const t = times(input({ date: "2026-10-25", now: at("09:00", "2026-10-20") }));
    expect(t[0]).toBe("10:00");
    expect(t.at(-1)).toBe("18:00");
    expect(t).toHaveLength(33);
  });

  it("SL-13: a salon in Europe/Warsaw — slots are right relative to UTC", () => {
    const tz = "Europe/Warsaw";
    const winter = computeSlots(input({ tz, now: Date.UTC(2026, 11, 15, 8), date: DAY }));
    expect(winter[0]!.startAt).toBe(Date.UTC(2026, 11, 16, 9, 0)); // 10:00 CET = 09:00 UTC
    expect(winter.at(-1)!.startAt).toBe(Date.UTC(2026, 11, 16, 17, 0));

    const summer = computeSlots(input({ tz, now: Date.UTC(2026, 6, 10, 8), date: "2026-07-15" }));
    expect(summer[0]!.startAt).toBe(Date.UTC(2026, 6, 15, 8, 0)); // 10:00 CEST = 08:00 UTC

    // The same wall time in Kyiv is one hour earlier in UTC.
    const kyiv = computeSlots(input({ now: Date.UTC(2026, 11, 15, 8), date: DAY }));
    expect(kyiv[0]!.startAt).toBe(Date.UTC(2026, 11, 16, 8, 0));
  });

  it("SL-15: 10 masters × 14 days in under 5 ms", () => {
    const start = "2026-12-15";
    const masters = Array.from({ length: 10 }, (_, i) =>
      master({
        id: `m${i}`,
        sort: i,
        hours: [{ startMin: hm("09:00"), endMin: hm("21:00") }],
        breaks: [{ startMin: hm("14:00"), endMin: hm("14:30") }],
      }),
    );
    const days = Array.from({ length: 14 }, (_, d) => addDays(start, d + 1));
    const busyFor = (date: string) =>
      [10, 12, 15, 17, 19].map((h) => ({ startAt: localToUtc(date, h * 60, KYIV), endAt: localToUtc(date, h * 60 + 45, KYIV) }));
    const inputs = days.map((date) => input({ date, now: at("08:00", start), masters: masters.map((m) => ({ ...m, busy: busyFor(date) })) }));
    const run = () => {
      let n = 0;
      for (const inp of inputs) n += computeSlots(inp).length;
      return n;
    };
    expect(run()).toBeGreaterThan(0); // warm-up (JIT, Intl caches)
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      run();
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(5);
  });
});
