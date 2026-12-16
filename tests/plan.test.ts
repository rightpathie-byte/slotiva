// Ready-made timetables for a visit to several masters (decision 113; MV-01…MV-06).
import { describe, expect, it } from "vitest";
import { MAX_WAIT_MIN, permutations, planVisits, type PlanDay, type PlanUnit } from "../src/core/plan";
import { freeDay, type SlotMaster } from "../src/core/slots";
import { addDays, hm, localToUtc, MINUTE_MS, utcToLocal, weekday } from "../src/core/time";

const TZ = "Europe/Kyiv";
const TODAY = "2026-12-14"; // Monday
const NOW = localToUtc(TODAY, hm("08:00"), TZ);
const at = (date: string, time: string) => localToUtc(date, hm(time), TZ);
const clock = (ms: number) => {
  const { date, minute } = utcToLocal(ms, TZ);
  return `${date.slice(8)} ${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};

type Hours = [string, string];
interface M {
  id: string;
  hours?: Hours;
  /** Days he works on, offsets from today; default: all. */
  days?: number[];
  busy?: { day: number; from: string; to: string }[];
}

function days(list: M[], n = 14, bufferMin = 10): PlanDay[] {
  return Array.from({ length: n }, (_, offset) => {
    const date = addDays(TODAY, offset);
    const masters = list.map(
      (m): SlotMaster => ({
        id: m.id,
        hours: !m.days || m.days.includes(offset) ? [{ startMin: hm((m.hours ?? ["10:00", "19:00"])[0]), endMin: hm((m.hours ?? ["10:00", "19:00"])[1]) }] : [],
        breaks: [],
        timeOff: [],
        busy: (m.busy ?? []).filter((b) => b.day === offset).map((b) => ({ startAt: at(date, b.from), endAt: at(date, b.to) })),
        bookingsToday: 0,
        sort: 0,
      }),
    );
    return { date, offset, weekend: weekday(date) >= 5, day: freeDay({ date, tz: TZ, now: NOW, rules: { stepMin: 15, bufferMin, minLeadMin: 60, horizonDays: 30 }, masters }) };
  });
}
const unit = (key: string, durationMin: number, ...masterIds: string[]): PlanUnit => ({ key, durationMin, masterIds });
const opts = { merge: true, bufferMin: 10, stepMin: 15 };
const show = (p: { parts: { keys: string[]; masterId: string; startAt: number; endAt: number }[] }) => p.parts.map((x) => `${x.keys.join("+")}@${x.masterId} ${clock(x.startAt)}–${clock(x.endAt).slice(3)}`);

describe("planVisits", () => {
  it("MV-01: three masters, all free → the soonest day, one after another without waiting", () => {
    const plans = planVisits([unit("nails", 60, "o"), unit("brows", 45, "v"), unit("hair", 60, "a")], days([{ id: "o" }, { id: "v" }, { id: "a" }]), opts);
    expect(plans[0]).toMatchObject({ kind: "one_day", waitMin: 0 });
    expect(plans[0]!.parts).toHaveLength(3);
    expect(clock(plans[0]!.parts[0]!.startAt)).toBe("14 10:00");
    expect(clock(plans[0]!.parts[2]!.endAt)).toMatch(/^14 12:45/);
    expect(plans.map((p) => p.kind)).toEqual(["one_day", "afternoon", "weekend"]);
    expect(clock(plans[2]!.parts[0]!.startAt).slice(0, 2)).toBe("19");
  });

  it("MV-02: busy masters → the order of services is changed rather than making the client wait", () => {
    const list: M[] = [{ id: "o", busy: [{ day: 0, from: "10:00", to: "11:00" }] }, { id: "v", hours: ["10:00", "12:00"] }];
    const [best] = planVisits([unit("nails", 60, "o"), unit("brows", 75, "v")], days(list), opts);
    expect(show(best!)).toEqual(["brows@v 14 10:00–11:15", "nails@o 14 11:15–12:15"]);
    expect(best!.waitMin).toBe(0);
  });

  it("MV-02: hours of waiting today lose to a day without waiting", () => {
    const list: M[] = [{ id: "o", hours: ["10:00", "11:00"], days: [0] }, { id: "v", hours: ["12:15", "14:00"], days: [0] }];
    const withTomorrow: M[] = [{ ...list[0]!, days: [0, 1] }, { id: "v", hours: ["12:15", "14:00"], days: [0] }, { id: "v2", hours: ["11:00", "14:00"], days: [1] }];
    const units = [unit("nails", 60, "o"), unit("brows", 45, "v", "v2")];
    expect(planVisits(units, days(list), opts)[0]).toMatchObject({ kind: "one_day", waitMin: 75 });
    expect(show(planVisits(units, days(withTomorrow), opts)[0]!)).toEqual(["nails@o 15 10:00–11:00", "brows@v2 15 11:00–11:45"]);
  });

  it("MV-03: no common day → two visits, as soon as possible", () => {
    const list: M[] = [{ id: "o", days: [1, 3] }, { id: "v", days: [2, 4] }, { id: "a", days: [2, 5] }];
    const plans = planVisits([unit("nails", 60, "o"), unit("brows", 45, "v"), unit("hair", 60, "a")], days(list), opts);
    expect(plans).toHaveLength(1);
    expect(plans[0]!.kind).toBe("two_days");
    const dates = plans[0]!.parts.map((p) => clock(p.startAt).slice(0, 2));
    expect(dates).toEqual(["15", "16", "16"]);
  });

  it("MV-03: the common day is weeks away → two visits this week come first, one day is still offered", () => {
    const list: M[] = [{ id: "o", days: [1, 12] }, { id: "v", days: [2, 12] }];
    const plans = planVisits([unit("nails", 60, "o"), unit("brows", 45, "v")], days(list), opts);
    expect(plans.slice(0, 2).map((p) => p.kind)).toEqual(["two_days", "one_day"]);
    const near = planVisits([unit("nails", 60, "o"), unit("brows", 45, "v")], days([{ id: "o", days: [1, 7] }, { id: "v", days: [2, 7] }]), opts);
    expect(near.slice(0, 2).map((p) => p.kind)).toEqual(["one_day", "two_days"]);
  });

  it("MV-03: only one part of the day is free → another day is offered too, never a single card without a choice", () => {
    const list: M[] = [{ id: "o", hours: ["10:00", "11:00"], days: [1, 3] }, { id: "v", hours: ["11:00", "12:00"], days: [1, 3] }];
    const plans = planVisits([unit("nails", 60, "o"), unit("brows", 45, "v")], days(list, 5), opts);
    expect(plans.map((p) => [p.kind, clock(p.parts[0]!.startAt)])).toEqual([["one_day", "15 10:00"], ["other_day", "17 10:00"]]);
  });

  it("MV-03: waiting longer than an hour and a half in all is not offered as one visit", () => {
    const list: M[] = [{ id: "o", hours: ["10:00", "11:00"], days: [0] }, { id: "v", hours: ["12:45", "14:00"], days: [0] }];
    expect(planVisits([unit("nails", 60, "o"), unit("brows", 45, "v")], days(list), opts)).toEqual([]);
    expect(MAX_WAIT_MIN).toBe(90);
  });

  it("MV-04: one master's services in a row are one booking; when a visit is moved they stay apart", () => {
    const units = [unit("nails", 60, "o"), unit("removal", 15, "o"), unit("hair", 60, "a")];
    const d = days([{ id: "o" }, { id: "a" }]);
    const merged = planVisits(units, d, opts)[0]!;
    expect(merged.parts.map((p) => p.keys.length).sort()).toEqual([1, 2]);
    expect(planVisits(units, d, { ...opts, merge: false })[0]!.parts).toHaveLength(3);
  });

  it("MV-05: every timetable is possible: inside free time, the breaks kept, never two masters at once", () => {
    const ids = ["a", "b", "c", "d"];
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 60; run++) {
      const list = ids.map((id): M => ({
        id,
        days: [0, 1, 2, 3, 4, 5, 6].filter(() => rnd(3) > 0),
        busy: Array.from({ length: 10 }, () => {
          const from = 10 + rnd(8);
          return { day: rnd(7), from: `${from}:${rnd(2) ? "00" : "15"}`, to: `${from + 1}:${rnd(2) ? "00" : "30"}` };
        }),
      }));
      const units = [0, 1, 2].slice(0, 2 + rnd(2)).map((i) => unit(`s${i}`, [45, 60, 90][rnd(3)]!, ...ids.filter(() => rnd(2) > 0)));
      const ds = days(list, 7);
      for (const p of planVisits(units, ds, opts)) {
        expect(p.parts.flatMap((x) => x.keys).sort()).toEqual(units.map((u) => u.key));
        p.parts.forEach((x, i) => {
          const day = ds.find((d) => d.date === utcToLocal(x.startAt, TZ).date)!;
          expect(day.day.free.get(x.masterId)!.some(([s, e]) => x.startAt >= s && x.endAt <= e)).toBe(true);
          for (const k of x.keys) expect(units.find((u) => u.key === k)!.masterIds).toContain(x.masterId);
          const prev = p.parts[i - 1];
          if (prev) expect(x.startAt).toBeGreaterThanOrEqual(prev.endAt);
          const before = p.parts.slice(0, i).filter((y) => y.masterId === x.masterId).pop();
          if (before && before.endAt !== x.startAt) expect(x.startAt - before.endAt).toBeGreaterThanOrEqual(10 * MINUTE_MS);
        });
      }
    }
  });

  it("MV-06: a service nobody does → no timetable; the orders of three services are six", () => {
    expect(planVisits([unit("nails", 60, "o"), unit("x", 60)], days([{ id: "o" }]), opts)).toEqual([]);
    expect(permutations([1, 2, 3])).toHaveLength(6);
  });

  it("MV-06: the worst case is cheap enough for the 10 ms of the free plan", () => {
    const busy = Array.from({ length: 31 }, (_, day) => [10, 12, 14, 16].map((h) => ({ day, from: `${h}:00`, to: `${h + 1}:30` }))).flat();
    const list: M[] = ["a", "b", "c", "d"].map((id) => ({ id, busy }));
    const units = [unit("s1", 45, "a", "b"), unit("s2", 45, "c", "d"), unit("s3", 45, "a", "c")];
    const ds = days(list, 31);
    planVisits(units, ds, opts); // warm up
    const runs = Array.from({ length: 15 }, () => {
      const t = performance.now();
      planVisits(units, ds, opts);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    console.log("plan ms, median:", runs[7]!.toFixed(2));
    expect(runs[7]!).toBeLessThan(8);
  });
});
