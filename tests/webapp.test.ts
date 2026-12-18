// Mini App launch bugs found on a phone (stage 5, part A).
import { describe, expect, it } from "vitest";
import type { BookingDto, SalonDto } from "../shared/types";
import { beforeDeadline, draftFromBooking, movedBooking, priceChanged, reviewedBooking, withoutBooking } from "../webapp/src/lib/booking";
import { applyMainButton, isRestorable, mainButtonParams, routeFromHash } from "../webapp/src/lib/launch";

describe("Mini App launch", () => {
  it("Telegram's launch params in the hash are not a route (bot «Записатися» opened a stub)", () => {
    expect(routeFromHash("#tgWebAppData=query_id%3DAA&tgWebAppVersion=8.0&tgWebAppPlatform=ios")).toBe("/");
    expect(routeFromHash("")).toBe("/");
    expect(routeFromHash("#")).toBe("/");
    expect(routeFromHash("#/")).toBe("/");
    expect(routeFromHash("#/book/services")).toBe("/book/services");
    expect(routeFromHash("#/my?tgWebAppData=x&tgWebAppVersion=8.0")).toBe("/my");
    expect(routeFromHash("#/go/resch_abc-1&tgWebAppData=x")).toBe("/go/resch_abc-1");
  });

  it("hiding the MainButton never sends an empty text (Telegram throws → blank screen after «Назад»)", () => {
    const hidden = mainButtonParams({ text: "", visible: false, active: false, progress: false }, null);
    expect(hidden).not.toHaveProperty("text");
    expect(hidden.is_visible).toBe(false);
    const shown = mainButtonParams({ text: "Далі", visible: true, active: true, progress: false }, { ctaBg: "#111111", ctaText: "#ffffff", idleBg: "#eeeeee", idleText: "#777777" });
    expect(shown).toMatchObject({ text: "Далі", is_visible: true, is_active: true, color: "#111111", text_color: "#ffffff" });
    expect(mainButtonParams({ text: "Далі", visible: true, active: true, progress: true }, null).is_active).toBe(false);
    // Inactive «Далі» looks inactive: Telegram's native button does not grey out by itself.
    const idle = mainButtonParams({ text: "Далі", visible: true, active: false, progress: false }, { ctaBg: "#111111", ctaText: "#ffffff", idleBg: "#eeeeee", idleText: "#777777" });
    expect(idle).toMatchObject({ is_active: false, color: "#eeeeee", text_color: "#777777" });
  });

  it("E8: only a draft with chosen services brings the client back to a step (not an empty «Оберіть послуги»)", () => {
    expect(isRestorable(null)).toBe(false);
    expect(isRestorable({ step: "/book/services", services: [] })).toBe(false);
    expect(isRestorable({ step: null, services: ["a"] })).toBe(false);
    expect(isRestorable({ step: "/book/services", services: ["a"] })).toBe(true);
    expect(isRestorable({ step: "/book/time", services: ["a", "b"] })).toBe(true);
  });
});

const booking = (id: string, startAt: number, extra: Partial<BookingDto> = {}): BookingDto => ({
  id,
  groupId: null,
  status: "confirmed",
  masterId: "m1",
  masterName: "Оксана",
  startAt,
  endAt: startAt + 3_600_000,
  items: [
    { serviceId: "s1", name: { uk: "Манікюр", en: "Manicure" }, priceMinor: 45000, durationMin: 60 },
    { serviceId: "gone", name: { uk: "Стара", en: "Old" }, priceMinor: 100, durationMin: 15 },
  ],
  totalMinor: 45100,
  prepayMinor: 0,
  paymentMode: "onsite",
  cancelDeadlineAt: startAt - 3 * 3_600_000,
  holdUntil: null,
  lateCancel: false,
  reviewed: false,
  icsUrl: null,
  ...extra,
});
const salon = { services: [{ id: "s1" }], masters: [{ id: "m1" }] } as unknown as SalonDto;

describe("client booking actions", () => {
  it("C-11: «Записатися знову» keeps services still offered and the master; a gone master → «any»", () => {
    expect(draftFromBooking(booking("a", 1), salon, "rebook")).toEqual({ services: ["s1"], master: "m1" });
    expect(draftFromBooking(booking("a", 1, { masterId: "m9" }), salon, "rebook")).toEqual({ services: ["s1"], master: "any" });
    // A reschedule moves the same visit: all its services stay.
    expect(draftFromBooking(booking("a", 1), salon, "reschedule").services).toEqual(["s1", "gone"]);
  });

  it("RU-05: «Перенести» only before the free-cancellation deadline", () => {
    const b = booking("a", 10 * 3_600_000);
    expect(beforeDeadline(b, b.cancelDeadlineAt - 1)).toBe(true);
    expect(beforeDeadline(b, b.cancelDeadlineAt)).toBe(false);
  });

  it("optimistic changes: cancel removes, reschedule moves and re-sorts, review marks; nothing else changes", () => {
    const list = [booking("a", 1000), booking("b", 2000)];
    expect(withoutBooking(list, "a").map((b) => b.id)).toEqual(["b"]);
    const moved = movedBooking(list, "a", 5000, 3_600_000);
    expect(moved.map((b) => [b.id, b.startAt, b.endAt])).toEqual([
      ["b", 2000, 2000 + 3_600_000],
      ["a", 5000, 5000 + 3_600_000],
    ]);
    expect(reviewedBooking(list, "b").map((b) => b.reviewed)).toEqual([false, true]);
    expect(list[0]?.startAt).toBe(1000); // the cached list itself is untouched: rollback puts it back as it was
  });
});

/** Behaves like Telegram's MainButton: hideProgress() turns the button back ON (telegram-web-app.js). */
function fakeButton() {
  const b = {
    isActive: true,
    isProgressVisible: false,
    setParams(p: { is_active?: boolean }) {
      if (p.is_active !== undefined) b.isActive = p.is_active;
    },
    showProgress() {
      b.isProgressVisible = true;
    },
    hideProgress() {
      if (!b.isActive) b.isActive = true;
      b.isProgressVisible = false;
    },
  };
  return b;
}

describe("native MainButton", () => {
  it("an inactive «Далі» stays inactive (Telegram's hideProgress re-enables the button)", () => {
    const b = fakeButton();
    applyMainButton(b, { text: "Далі", visible: true, active: true, progress: true }, null);
    expect(b.isProgressVisible).toBe(true);
    applyMainButton(b, { text: "Далі", visible: true, active: false, progress: false }, null);
    expect(b).toMatchObject({ isActive: false, isProgressVisible: false });
    applyMainButton(b, { text: "Далі", visible: true, active: false, progress: false }, null);
    expect(b.isActive).toBe(false);
  });
});


describe("E9: the price changed while booking", () => {
  it("is told about once both prices are known, and not when the draft is cleared after the booking", () => {
    expect(priceChanged(45_000, 50_000)).toBe(true);
    expect(priceChanged(45_000, 45_000)).toBe(false);
    expect(priceChanged(null, 45_000)).toBe(false);
    expect(priceChanged(45_000, 0)).toBe(false);
  });
});

describe("E17: a failed refresh does not take the loaded data away", () => {
  const query = (error: unknown, data: unknown) => ({ error, data, refetch: () => undefined });

  it("only a query that failed and has nothing to show is an error of the screen", async () => {
    const { failed } = await import("../webapp/src/lib/failed");
    const ok = query(null, []);
    const stale = query(new Error("x"), []);
    const empty = query(new Error("y"), undefined);
    expect(failed(ok, stale)).toBeNull();
    expect(failed(query(null, undefined))).toBeNull();
    expect(failed(stale, empty)).toBe(empty);
  });
});
