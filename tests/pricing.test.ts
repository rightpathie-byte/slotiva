import { describe, expect, it } from "vitest";
import { uah } from "../src/core/money";
import { prepayAmount, resolvePaymentMode, totals } from "../src/core/pricing";

describe("pricing", () => {
  it("PR-01: fixed prepayment 200 грн on a 150 грн booking → 150 грн", () => {
    expect(prepayAmount(uah(150), "deposit", { prepayType: "fixed", prepayValue: uah(200) })).toBe(uah(150));
    expect(prepayAmount(uah(650), "deposit", { prepayType: "fixed", prepayValue: uah(200) })).toBe(uah(200));
  });

  it("PR-02: 30% of 650 грн → 195 грн, rounded up to a whole hryvnia", () => {
    expect(prepayAmount(uah(650), "deposit", { prepayType: "percent", prepayValue: 30 })).toBe(uah(195));
    // 30% of 655 грн = 196.50 → 197 грн
    expect(prepayAmount(uah(655), "deposit", { prepayType: "percent", prepayValue: 30 })).toBe(uah(197));
  });

  it("PR-03: 1% of 50 грн → at least 1 грн", () => {
    expect(prepayAmount(uah(50), "deposit", { prepayType: "percent", prepayValue: 1 })).toBe(uah(1));
  });

  it("PR-04: full payment = the sum; everything in kopiyky, no fractions", () => {
    const { totalMinor } = totals([
      { priceMinor: 45050, durationMin: 60 },
      { priceMinor: 15000, durationMin: 15 },
    ]);
    expect(totalMinor).toBe(60050);
    expect(prepayAmount(totalMinor, "full", { prepayType: "percent", prepayValue: 30 })).toBe(60050);
    expect(prepayAmount(totalMinor, "onsite", { prepayType: "percent", prepayValue: 30 })).toBe(0);
    for (const pct of [1, 7, 13, 30, 33, 99, 100]) {
      const v = prepayAmount(totalMinor, "deposit", { prepayType: "percent", prepayValue: pct });
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeLessThanOrEqual(totalMinor);
    }
  });

  it("payment mode: strictest service wins, inherit = salon; forced prepay turns onsite into deposit", () => {
    expect(resolvePaymentMode([{ paymentMode: "inherit" }, { paymentMode: "deposit" }], "onsite")).toBe("deposit");
    expect(resolvePaymentMode([{ paymentMode: "inherit" }], "full")).toBe("full");
    expect(resolvePaymentMode([{ paymentMode: "onsite" }], "deposit")).toBe("onsite");
    expect(resolvePaymentMode([{ paymentMode: "inherit" }], "onsite", true)).toBe("deposit");
    expect(resolvePaymentMode([{ paymentMode: "full" }], "onsite", true)).toBe("full");
  });
});
