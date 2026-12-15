// Salon settings (A-11): partial saves, rules that work at once, refused values, who may change them.
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../shared/types";
import { bookingBody, createTestApi, kyiv, makeMember, MARYNA, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";

const ADMIN = { id: 301, first_name: "Адмін" };
const ANNA = { id: 201, first_name: "Анна" };
const TUE = "2026-12-15";

let api: TestApi;
let tid: string;
let admin: Caller;
let client: Caller;
const save = (body: unknown) => admin("PATCH", "/api/admin/settings", body);

beforeEach(async () => {
  api = createTestApi({ MODE: "production" });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  admin = api.as(ADMIN);
  client = api.as(ANNA);
});

const slotsOf = async (date = TUE) => {
  const r = await client("GET", `/api/slots?services=${SVC(tid, "manicure-classic")}&master=${OKSANA(tid)}&date=${date}`);
  return [...r.body.morning, ...r.body.afternoon, ...r.body.evening].map((s: { startAt: number }) => s.startAt) as number[];
};

describe("SE-01: reading and saving", () => {
  it("profile, rules, style and admins; only the sent fields change", async () => {
    const before = (await admin("GET", "/api/admin/settings")).body;
    expect(before).toMatchObject({ rules: DEFAULT_SETTINGS, theme: "powder", admins: [{ tgId: ADMIN.id, name: "Адмін" }] });

    const r = await save({ salon: { name: "  Нова назва ", addressEn: "1 Main St", geo: { lat: 50.45, lng: 30.52 }, phone: "067 123 45 67", instagram: "https://www.instagram.com/lumi.kyiv/?hl=uk" } });
    expect(r.status).toBe(200);
    expect(r.body.salon).toEqual({ ...before.salon, name: "Нова назва", addressEn: "1 Main St", geo: { lat: 50.45, lng: 30.52 }, phone: "+380671234567", instagram: "lumi.kyiv" });
    expect(r.body.rules).toEqual(before.rules);
    expect((await client("GET", "/api/salon")).body.salon).toMatchObject({ name: "Нова назва", phone: "+380671234567" });

    // Optional fields can be cleared.
    const cleared = await save({ salon: { geo: null, phone: "", instagram: "", addressEn: "" } });
    expect(cleared.body.salon).toMatchObject({ geo: null, phone: "", instagram: "", addressEn: "" });
  });

  it("two changes at the same time do not undo each other", async () => {
    await Promise.all([save({ rules: { bufferMin: 10 } }), save({ rules: { horizonDays: 60 } }), save({ theme: "sand" })]);
    const r = await admin("GET", "/api/admin/settings");
    expect(r.body).toMatchObject({ theme: "sand", rules: { ...DEFAULT_SETTINGS, bufferMin: 10, horizonDays: 60 } });
  });

  it("the style reaches the client's /me and /salon", async () => {
    await save({ theme: "sage" });
    expect((await client("GET", "/api/me")).body.me.salon.theme).toBe("sage");
    expect((await client("GET", "/api/salon")).body.salon.theme).toBe("sage");
  });
});

describe("SE-02: rules work at once", () => {
  it("slot step, horizon and lead time change the free slots", async () => {
    const quarter = await slotsOf();
    await save({ rules: { slotStepMin: 60 } });
    const hourly = await slotsOf();
    expect(hourly.length).toBeGreaterThan(0);
    expect(hourly.length).toBeLessThan(quarter.length);
    expect(hourly.every((s, i) => i === 0 || s - (hourly[i - 1] as number) >= 60 * 60_000)).toBe(true);

    await save({ rules: { minLeadMin: 24 * 60 } }); // now is Monday 08:00
    expect((await slotsOf()).every((s) => s >= kyiv(TUE, "08:00"))).toBe(true);
    await save({ rules: { horizonDays: 1 } });
    expect(await slotsOf("2026-12-17")).toEqual([]);
  });

  it("buffer, manual approval and the limit of active bookings", async () => {
    await save({ rules: { bufferMin: 30, manualApproval: true, maxActive: 1 } });
    const r = await client("POST", "/api/bookings", bookingBody(tid, kyiv(TUE, "11:00")));
    expect(r.body.booking.status).toBe("pending_approval");
    expect(await slotsOf()).not.toContain(r.body.booking.endAt + 15 * 60_000);
    const second = await client("POST", "/api/bookings", bookingBody(tid, kyiv(TUE, "16:00"), { master: MARYNA(tid) }));
    expect(second.body.error.code).toBe("LIMIT_ACTIVE");
  });

  it("cancel deadline applies to new bookings", async () => {
    await save({ rules: { cancelDeadlineH: 12 } });
    const r = await client("POST", "/api/bookings", bookingBody(tid, kyiv(TUE, "11:00")));
    expect(r.body.booking.cancelDeadlineAt).toBe(kyiv("2026-12-14", "23:00"));
  });
});

describe("SE-03: refused", () => {
  it("bad values and unknown fields → 422, nothing is saved", async () => {
    const before = (await admin("GET", "/api/admin/settings")).body;
    for (const body of [
      { salon: { name: "  " } },
      { salon: { phone: "abc" } },
      { salon: { instagram: "не інстаграм" } },
      { salon: { timezone: "Mars/Base" } },
      { salon: { geo: { lat: 95, lng: 0 } } },
      { rules: { slotStepMin: 7 } },
      { rules: { bufferMin: 31 } },
      { rules: { maxActive: 0 } },
      { theme: "neon" },
      { preset: "sto" },
      { salon: { mode: "demo" } },
    ]) {
      expect((await save(body)).status, JSON.stringify(body)).toBe(422);
    }
    expect((await admin("GET", "/api/admin/settings")).body).toEqual(before);
  });

  it("C-07: the prepayment rule is saved only whole and with a sensible value", async () => {
    const pay = (payment: unknown) => save({ rules: { payment } });
    for (const bad of [
      { mode: "deposit" },
      { mode: "deposit", prepayType: "percent", prepayValue: 0 },
      { mode: "deposit", prepayType: "percent", prepayValue: 101 },
      { mode: "deposit", prepayType: "fixed", prepayValue: 30 },
      { mode: "deposit", prepayType: "fixed", prepayValue: 20_050 },
      { mode: "free", prepayType: "percent", prepayValue: 30 },
    ])
      expect((await pay(bad)).status, JSON.stringify(bad)).toBe(422);
    const good = { mode: "deposit", prepayType: "fixed", prepayValue: 20_000 };
    expect((await pay(good)).status).toBe(200);
    expect((await admin("GET", "/api/admin/settings")).body.rules.payment).toEqual(good);
  });

  it("clients may neither read nor change settings", async () => {
    expect((await client("GET", "/api/admin/settings")).status).toBe(403);
    expect((await client("PATCH", "/api/admin/settings", { theme: "sand" })).status).toBe(403);
  });
});
