// Pure logic of the admin catalog screens (08-quality AD-20, AD-21).
import { describe, expect, it } from "vitest";
import { formToWeek, mergeOrder, parsePrice, priceInput, switchDay, weekToForm, type DayInput } from "../webapp/src/lib/catalogForm";

const r = (weekday: number, startMin: number, endMin: number) => ({ weekday, startMin, endMin });
import { dropIndex, moveTo } from "../webapp/src/lib/sortable";

describe("AD-20: price input", () => {
  it("spaces, comma and kopiyky; anything else is not a price", () => {
    expect(parsePrice("450")).toBe(45_000);
    expect(parsePrice("1 100,50")).toBe(110_050);
    expect(parsePrice("0")).toBe(0);
    for (const bad of ["", "-5", "12.345", "abc", "1e3"]) expect(parsePrice(bad)).toBe(null);
    for (const minor of [45_000, 110_050, 5]) expect(parsePrice(priceInput(minor))).toBe(minor);
  });
});

describe("AD-21: weekly hours form", () => {
  it("there and back; two ranges of a day become one with a break", () => {
    const week = { hours: [r(0, 600, 1140), r(2, 600, 780), r(2, 840, 1080)], breaks: [r(0, 840, 870)] };
    const form = weekToForm(week);
    expect(form.map((d) => d.on)).toEqual([true, false, true, false, false, false, false]);
    expect(formToWeek(form)).toEqual({ hours: [r(0, 600, 1140), r(2, 600, 1080)], breaks: [r(0, 840, 870), r(2, 780, 840)] });
  });

  it("wrong times → null", () => {
    const day = (over: Partial<DayInput>): DayInput[] => [{ on: true, from: "10:00", to: "19:00", breaks: [], ...over }];
    expect(formToWeek(day({}))).not.toBe(null);
    expect(formToWeek(day({ to: "09:00" }))).toBe(null);
    expect(formToWeek(day({ from: "" }))).toBe(null);
    expect(formToWeek(day({ breaks: [{ from: "18:30", to: "19:30" }] }))).toBe(null);
    expect(formToWeek(day({ breaks: [{ from: "13:00", to: "14:00" }, { from: "13:30", to: "14:30" }] }))).toBe(null);
    expect(formToWeek(day({ on: false, to: "01:00" }))).toEqual({ hours: [], breaks: [] });
  });

  it("a day switched on copies the nearest working day", () => {
    const form = weekToForm({ hours: [r(0, 540, 1020)], breaks: [r(0, 780, 810)] });
    expect(switchDay(form, 3, true)[3]).toEqual({ on: true, from: "09:00", to: "17:00", breaks: [{ from: "13:00", to: "13:30" }] });
    expect(switchDay(weekToForm({ hours: [], breaks: [] }), 1, true)[1]).toMatchObject({ on: true, from: "10:00", to: "19:00" });
  });

  it("order of one category inside the whole list", () => {
    expect(mergeOrder(["a", "x", "b", "c"], ["c", "a", "b"])).toEqual(["c", "x", "a", "b"]);
  });
});

describe("AD-22: dragging a row", () => {
  it("takes a neighbour's place past its middle, stops at the ends", () => {
    const h = [60, 60, 80, 60];
    expect(dropIndex(h, 0, 30)).toBe(0);
    expect(dropIndex(h, 0, 31)).toBe(1);
    expect(dropIndex(h, 0, 101)).toBe(2);
    expect(dropIndex(h, 0, 999)).toBe(3);
    expect(dropIndex(h, 3, -41)).toBe(2);
    expect(dropIndex(h, 3, -999)).toBe(0);
    expect(dropIndex(h, 1, 0)).toBe(1);
    expect(moveTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });
});
