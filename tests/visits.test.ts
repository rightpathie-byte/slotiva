// A visit to several masters through the real app: all or nothing, one payment, moving and cancelling (MV-10…MV-30).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/api/context";
import { paidShare, splitPrepay } from "../src/core/pricing";
import { runScheduled } from "../src/scheduler";
import { SUBREQUEST_BUDGET } from "../src/scheduler/budget";
import { bookingBody, call, createTestApi, H, idemKey, kyiv, makeMember, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";
import { installFakeMono, MONO_TOKEN, type FakeMono } from "./helpers/fakeMono";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const OKSANA_TG = { id: 302, first_name: "Оксана", language_code: "uk" };
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const IRA = { id: 202, first_name: "Іра", language_code: "uk" };
const WED = "2026-12-16"; // all four masters work
const THU = "2026-12-17";

let mono: FakeMono;
let api: TestApi;
let tid: string;
let anna: Caller;
let admin: Caller;

beforeEach(async () => {
  mono = installFakeMono();
  api = createTestApi({ MODE: "production", MONO_TOKEN });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  await makeMember(api, tid, OKSANA_TG, "master", OKSANA(tid));
  admin = api.as(ADMIN);
  anna = api.as(ANNA);
  defaultTelegram().calls.length = 0;
});
afterEach(() => {
  mono.restore();
  clock.now = () => NOW;
});

const svc = (k: string) => SVC(tid, k);
const M = (k: string) => `${tid}:m:${k}`;
const quiet = () => void (defaultTelegram().calls.length = 0);
const texts = (chat: number) => defaultTelegram().calls.filter((c) => isMessage(c) && c.body.chat_id === chat).map(shown);
const rows = () => api.t.sqlite.prepare("select * from bookings order by start_at").all() as Record<string, string | number | null>[];
const version = (id: string) => rows().find((r) => r.id === id)!.version;
const payment = async () => (await api.t.db.query.payments.findMany())[0]!;
const deposit = () => admin("PATCH", "/api/admin/settings", { rules: { payment: { mode: "deposit", prepayType: "percent", prepayValue: 30 } } });
/** 450 + 450 + 700: Оксана 11:00–12:00, Вікторія 12:00–12:45, Аліна 13:00–14:00. */
const parts = (date = WED) => [
  { services: [svc("manicure-classic")], master: M("oksana"), startAt: kyiv(date, "11:00") },
  { services: [svc("brow-shape")], master: "any", startAt: kyiv(date, "12:00") },
  { services: [svc("haircut-women")], master: "any", startAt: kyiv(date, "13:00") },
];
const post = (who: Caller = anna, over: Record<string, unknown> = {}) => who("POST", "/api/visits", { parts: parts(), name: "Олена", idempotencyKey: idemKey(), ...over });
async function visit(over: Record<string, unknown> = {}) {
  const r = await post(anna, over);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.bookings as { id: string; groupId: string; startAt: number; endAt: number; masterId: string; icsUrl: string | null }[];
}
/** The first invoice is the visit's. */
const pay = (over = {}) => {
  const { body, headers } = mono.signed(mono.set([...mono.invoices.keys()][0] as string, "success", over));
  return call(api.env, "POST", "/pay/mono/webhook", body, headers);
};
const cron = (ms: number, counter = { n: 0 }) => {
  clock.now = () => ms;
  return runScheduled(api.env, ms, counter).then(() => counter.n);
};

describe("splitPrepay", () => {
  it("MV-10: shares are whole hryvnias, together the prepayment, never above the price", () => {
    expect(splitPrepay(48_000, [45_000, 45_000, 70_000])).toEqual([13_500, 13_500, 21_000]);
    for (const [p, t] of [[10_000, [45_000, 15_000, 33_000]], [100, [45_000, 45_000]], [60_000, [45_000, 15_000]], [59_900, [45_000, 15_000]], [0, [100, 200]]] as [number, number[]][]) {
      const s = splitPrepay(p, t);
      expect(s.reduce((a, b) => a + b, 0)).toBe(p);
      s.forEach((x, i) => expect(x >= 0 && x <= t[i]!).toBe(true));
    }
  });
  it("MV-10: a cancelled part in time has no money with the salon, a late one has", () => {
    const b = { groupId: "g", status: "cancelled_client" as const, lateCancel: false, prepayMinor: 100 };
    expect([paidShare(b, 250), paidShare({ ...b, lateCancel: true }, 250), paidShare({ ...b, status: "confirmed" }, 250), paidShare({ ...b, groupId: null }, 250)]).toEqual([0, 100, 100, 250]);
  });
});

describe("timetables", () => {
  it("MV-11: services no one master does → timetables that can be booked as they are", async () => {
    const r = await anna("GET", `/api/plans?services=${["manicure-classic", "brow-shape", "haircut-women"].map(svc).join(",")}`);
    expect(r.status).toBe(200);
    expect(r.body.plans.length).toBeGreaterThan(1);
    for (const p of r.body.plans) {
      const res = await post(api.as({ id: 5000 + r.body.plans.indexOf(p), first_name: "Т" }), { parts: p.parts.map((x: { services: string[]; masterId: string; startAt: number }) => ({ services: x.services, master: x.masterId, startAt: x.startAt })) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
  });
  it("MV-11: neither services nor a visit, or both → VALIDATION", async () => {
    expect((await anna("GET", "/api/plans")).status).toBe(422);
    expect((await anna("GET", `/api/plans?services=${svc("brow-shape")}&visit=x`)).status).toBe(422);
  });
});

describe("booking", () => {
  it("MV-12: three bookings with one group, one limit, one message to the client, each master — their own part", async () => {
    const list = await visit();
    expect(list).toHaveLength(3);
    expect(new Set(list.map((b) => b.groupId))).toEqual(new Set([list[0]!.id]));
    expect(list.map((b) => b.masterId)).toEqual([M("oksana"), M("viktoriia"), M("alina")]);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toContain("11:00–14:00");
    expect(texts(ANNA.id)[0]).toContain("12:00–12:45 — Корекція і фарбування брів · Вікторія");
    expect(texts(ADMIN.id)).toHaveLength(1);
    expect(texts(OKSANA_TG.id)).toHaveLength(1);
    expect(texts(OKSANA_TG.id)[0]).toContain("11:00–12:00");
    expect(texts(OKSANA_TG.id)[0]).not.toContain("брів");
    const link = new URL(list[1]!.icsUrl!, "https://slotiva.example.workers.dev");
    const ics = await call(api.env, "GET", link.pathname + link.search);
    expect(String(ics.body).match(/BEGIN:VEVENT/g)).toHaveLength(3);
  });

  it("MV-13: one of the times is taken → nothing is booked at all", async () => {
    const taken = await api.as(IRA)("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "13:30"), { services: [svc("haircut-women")], master: M("alina") }));
    expect(taken.status).toBe(201);
    const r = await post();
    expect([r.status, r.body.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(rows()).toHaveLength(1);
  });

  it("MV-13: taken between the check and the insert → still nothing, not a half", async () => {
    let once = true;
    api.hooks.beforeBookingInsert = async () => {
      if (!once) return;
      once = false;
      expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "13:00"), { services: [svc("haircut-women")], master: M("alina") }))).status).toBe(201);
    };
    const r = await post();
    expect([r.status, r.body.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(rows()).toHaveLength(1);
    expect(api.t.sqlite.prepare("select count(*) n from booking_items").get()).toEqual({ n: 1 });
  });

  it("MV-14: the same key twice → the same visit", async () => {
    const key = idemKey();
    const a = await post(anna, { idempotencyKey: key });
    const b = await post(anna, { idempotencyKey: key });
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.bookings.map((x: { id: string }) => x.id)).toEqual(a.body.bookings.map((x: { id: string }) => x.id));
    expect(rows()).toHaveLength(3);
  });

  it("MV-15: the client in two places at once, a wrong hour, off the grid, the same service twice → refused", async () => {
    const p = parts();
    const bad = async (list: unknown[]) => (await post(anna, { parts: list })).body.error?.code;
    expect(await bad([p[0], { ...p[1], startAt: kyiv(WED, "11:30") }])).toBe("VALIDATION");
    expect(await bad([p[0], { ...p[1], startAt: kyiv(WED, "20:00") }])).toBe("OUT_OF_HOURS");
    expect(await bad([p[0], { ...p[1], startAt: kyiv(WED, "12:05") }])).toBe("OUT_OF_HOURS");
    expect(await bad([p[0], { ...p[1], services: p[0]!.services }])).toBe("VALIDATION");
    expect(await bad([p[0]])).toBe("VALIDATION");
    expect(rows()).toHaveLength(0);
  });
});

describe("one payment", () => {
  beforeEach(async () => void (await deposit()));

  it("MV-16: one invoice for all; paid → all confirmed, shares in proportion to prices", async () => {
    await visit();
    expect(mono.created).toHaveLength(1);
    expect(mono.created[0]).toMatchObject({ amount: 48_000 });
    expect(rows().map((r) => r.status)).toEqual(["pending_payment", "pending_payment", "pending_payment"]);
    await pay();
    expect(rows().map((r) => [r.status, r.prepay_minor])).toEqual([["confirmed", 13_500], ["confirmed", 13_500], ["confirmed", 21_000]]);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toMatch(/480/);
  });

  it("MV-17: not paid in time → all three times are free again, one message", async () => {
    await visit();
    quiet();
    const spent = await cron(NOW + 16 * MIN);
    expect(spent).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(rows().map((r) => r.status)).toEqual(["expired", "expired", "expired"]);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect((await post(api.as(IRA))).status).toBe(201);
  });

  it("MV-18: paid late while one of the times has been taken → everything is released and returned in full", async () => {
    await visit();
    await cron(NOW + 16 * MIN);
    expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "13:00"), { services: [svc("haircut-women")], master: M("alina"), payOnSite: true }))).status).toBe(201);
    await pay();
    expect(rows().filter((r) => r.group_id).map((r) => r.status)).toEqual(["expired", "expired", "expired"]);
    expect(await payment()).toMatchObject({ refundStatus: expect.stringMatching(/processing|done/), refundDueMinor: 48_000, refundMinor: 48_000 });
  });

  it("MV-19: one service cancelled → only its share goes back; then the rest → the rest, never more than paid", async () => {
    const list = await visit();
    await pay();
    quiet();
    const one = await anna("POST", `/api/bookings/${list[0]!.id}/cancel`);
    expect(one.body).toMatchObject({ refundMinor: 13_500 });
    // The client paid one sum for all: the message says why not all of it comes back.
    expect(texts(ANNA.id).at(-1)).toMatch(/Частку цієї послуги, 135 грн, повернемо[^]+345 грн лишаються за інші послуги/);
    expect(rows().map((r) => r.status)).toEqual(["cancelled_client", "confirmed", "confirmed"]);
    expect(await payment()).toMatchObject({ refundDueMinor: 13_500, refundMinor: 13_500, refundExtRef: expect.stringMatching(/_1$/) });
    const rest = await anna("POST", `/api/visits/${list[1]!.id}/cancel`);
    expect(rest.body).toMatchObject({ refundMinor: 34_500, late: false });
    expect(rows().map((r) => r.status)).toEqual(["cancelled_client", "cancelled_client", "cancelled_client"]);
    expect((await payment()).refundDueMinor).toBe(48_000);
    // Repeated tap: nothing more.
    expect((await anna("POST", `/api/visits/${list[1]!.id}/cancel`)).body.refundMinor).toBe(0);
    expect((await payment()).refundDueMinor).toBe(48_000);
    expect(texts(ANNA.id).length).toBe(2);
  });

  it("MV-19: one service of an unpaid visit can't be cancelled alone, the whole visit can", async () => {
    const list = await visit();
    expect((await anna("POST", `/api/bookings/${list[1]!.id}/cancel`)).status).toBe(422);
    expect((await anna("POST", `/api/visits/${list[1]!.id}/cancel`)).status).toBe(200);
    expect(rows().map((r) => r.status)).toEqual(["cancelled_client", "cancelled_client", "cancelled_client"]);
  });

  it("MV-20: statistics count the money once", async () => {
    await visit();
    await pay();
    await anna("POST", `/api/bookings/${rows()[0]!.id}/cancel`);
    const { statsRows } = await import("../src/db/repos/bookings");
    const s = await statsRows(api.t.db, tid, { from: NOW, to: NOW + 7 * 24 * H } as never);
    expect(s.bookings.map((b) => b.paidMinor).sort((a, b) => a - b)).toEqual([0, 13_500, 21_000]);
  });
});

describe("moving and cancelling", () => {
  it("MV-21: the whole visit moves at once; its own time is not in the way; one message", async () => {
    const list = await visit();
    const plans = await anna("GET", `/api/plans?visit=${list[1]!.id}`);
    expect(plans.status).toBe(200);
    expect(plans.body.plans[0].parts.map((p: { bookingId: string }) => p.bookingId).sort()).toEqual(list.map((b) => b.id).sort());
    quiet();
    const r = await anna("POST", `/api/visits/${list[0]!.id}/reschedule`, { parts: list.map((b) => ({ bookingId: b.id, startAt: b.startAt + 15 * MIN })) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(rows().map((x) => x.start_at)).toEqual(list.map((b) => b.startAt + 15 * MIN));
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(OKSANA_TG.id)).toHaveLength(1);
    expect(api.t.sqlite.prepare("select count(*) n from scheduled_jobs where kind = 'reminder24' and status = 'pending'").get()).toEqual({ n: 3 });
  });

  it("NT-11: a move of the whole visit leaves a master's part where it was → no «Перенесено» for them", async () => {
    const list = await visit();
    const move = (shift: (b: { masterId: string }) => number) =>
      anna("POST", `/api/visits/${list[0]!.id}/reschedule`, { parts: list.map((b) => ({ bookingId: b.id, startAt: b.startAt + shift(b) })) });
    quiet();
    expect((await move((b) => (b.masterId === M("alina") ? 30 * MIN : 0))).status).toBe(200);
    expect(texts(OKSANA_TG.id)).toEqual([]);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ADMIN.id)).toHaveLength(1);
  });

  it("MV-21: one new time is taken → nothing moves; a part left out → refused", async () => {
    const list = await visit();
    expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tid, kyiv(THU, "13:00"), { services: [svc("haircut-women")], master: M("alina") }))).status).toBe(201);
    const move = (b: { id: string }, i: number) => ({ bookingId: b.id, startAt: parts(THU)[i]!.startAt });
    const r = await anna("POST", `/api/visits/${list[0]!.id}/reschedule`, { parts: list.map(move) });
    expect(r.body.error.code).toBe("SLOT_TAKEN");
    expect(rows().filter((x) => x.group_id).map((x) => x.start_at)).toEqual(list.map((b) => b.startAt));
    expect((await anna("POST", `/api/visits/${list[0]!.id}/reschedule`, { parts: list.slice(0, 2).map(move) })).body.error.code).toBe("VALIDATION");
  });

  it("MV-22: one service can't be moved onto another one of the same visit", async () => {
    const list = await visit();
    const r = await anna("POST", `/api/bookings/${list[0]!.id}/reschedule`, { startAt: kyiv(WED, "12:15") });
    expect(r.body.error.code).toBe("SLOT_TAKEN");
    expect((await anna("POST", `/api/bookings/${list[0]!.id}/reschedule`, { startAt: kyiv(THU, "12:00") })).status).toBe(200);
  });

  it("MV-23: someone else's visit is not found", async () => {
    const list = await visit();
    const ira = api.as(IRA);
    await ira("GET", "/api/me");
    expect((await ira("POST", `/api/visits/${list[0]!.id}/cancel`)).status).toBe(404);
    expect((await ira("GET", `/api/plans?visit=${list[0]!.id}`)).status).toBe(404);
    expect((await ira("POST", `/api/visits/${list[0]!.id}/reschedule`, { parts: [{ bookingId: list[0]!.id, startAt: kyiv(THU, "12:00") }] })).status).toBe(404);
    expect(rows().every((r) => r.status === "confirmed")).toBe(true);
  });

  it("MV-24: late → counts as one late cancellation", async () => {
    const list = await visit();
    clock.now = () => kyiv(WED, "10:00");
    const r = await anna("POST", `/api/visits/${list[0]!.id}/cancel`);
    expect(r.body.late).toBe(true);
    expect(api.t.sqlite.prepare("select late_cancel_count n from clients where tg_id = ?").get(ANNA.id)).toEqual({ n: 1 });
  });
});

describe("AD-24: the admin books a visit to several masters", () => {
  const own = () => [
    { services: [svc("manicure-classic")], master: M("oksana"), startAt: kyiv(WED, "11:00") },
    { services: [svc("brow-shape")], master: M("viktoriia"), startAt: kyiv(WED, "12:00") },
    { services: [svc("haircut-women")], master: M("alina"), startAt: kyiv(WED, "13:00") },
  ];
  const make = (over: Record<string, unknown> = {}) =>
    admin("POST", "/api/admin/visits", { client: { name: "Марта", phone: "+380671234567" }, parts: own(), idempotencyKey: idemKey(), ...over });

  it("one visit, confirmed at once; each master gets their part; the same key again makes nothing new", async () => {
    const idempotencyKey = idemKey();
    const r = await make({ idempotencyKey });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.bookings.map((b: { status: string; source: string }) => [b.status, b.source])).toEqual(Array(3).fill(["confirmed", "phone"]));
    const list = rows();
    expect(new Set(list.map((b) => b.group_id)).size).toBe(1);
    expect(list[0]!.group_id).toBeTruthy();
    expect(new Set(list.map((b) => b.cancel_deadline_at)).size).toBe(1);
    expect(texts(OKSANA_TG.id)).toHaveLength(1);
    expect((await make({ idempotencyKey })).status).toBe(200);
    expect(rows()).toHaveLength(3);
  });

  it("a client from Telegram gets one message about the whole visit", async () => {
    await visit();
    const clientId = rows()[0]!.client_id;
    quiet();
    const r = await make({ client: { id: clientId }, parts: own().map((p) => ({ ...p, startAt: p.startAt + 24 * H })) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toContain("Аліна");
  });

  it("one part is taken or out of hours → nothing is booked and no client is left", async () => {
    expect((await api.as(IRA)("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "13:00"), { services: [svc("haircut-women")], master: M("alina") }))).status).toBe(201);
    expect((await make()).body.error.code).toBe("OVERLAP");
    expect((await make({ parts: own().map((p, i) => (i === 2 ? { ...p, startAt: kyiv(WED, "05:00") } : p)) })).body.error.code).toBe("OUT_OF_HOURS");
    expect(rows()).toHaveLength(1);
    expect((await admin("GET", "/api/admin/clients?q=Марта")).body.clients).toEqual([]);
  });

  it("the client in two places at once, a master without the service, a client's request → refused", async () => {
    expect((await make({ parts: own().map((p) => ({ ...p, startAt: kyiv(WED, "11:00") })) })).status).toBe(422);
    expect((await make({ parts: own().map((p) => ({ ...p, master: M("oksana") })) })).status).toBe(422);
    expect((await anna("POST", "/api/admin/visits", { client: { name: "Марта", phone: "+380671234567" }, parts: own(), idempotencyKey: idemKey() })).status).toBe(403);
    expect(rows()).toHaveLength(0);
  });
});

describe("salon side", () => {
  it("MV-25: the card shows the rest of the visit; cancel one part or all", async () => {
    const list = await visit();
    const card = await admin("GET", `/api/admin/bookings/${list[1]!.id}`);
    expect(card.body.visit.map((v: { id: string }) => v.id)).toEqual([list[0]!.id, list[2]!.id]);
    // Enough to draw each of them as a slide (decision 121).
    expect(card.body.visit[1]).toMatchObject({ masterId: M("alina"), status: "confirmed", totalMinor: 70_000, prepayMinor: expect.any(Number) });
    quiet();
    expect((await admin("POST", `/api/admin/bookings/${list[0]!.id}/cancel`, { version: version(list[0]!.id) })).status).toBe(200);
    expect(rows().map((r) => r.status)).toEqual(["cancelled_salon", "confirmed", "confirmed"]);
    expect((await admin("POST", `/api/admin/bookings/${list[1]!.id}/cancel`, { version: version(list[1]!.id), scope: "visit" })).status).toBe(200);
    expect(rows().map((r) => r.status)).toEqual(["cancelled_salon", "cancelled_salon", "cancelled_salon"]);
    expect(texts(ANNA.id)).toHaveLength(2);
  });

  it("MV-26: approval by hand → the whole visit in one tap", async () => {
    await admin("PATCH", "/api/admin/settings", { rules: { manualApproval: true } });
    const list = await visit();
    expect(rows().map((r) => r.status)).toEqual(["pending_approval", "pending_approval", "pending_approval"]);
    expect((await admin("POST", `/api/admin/bookings/${list[2]!.id}/approve`, { version: version(list[2]!.id) })).status).toBe(200);
    expect(rows().map((r) => r.status)).toEqual(["confirmed", "confirmed", "confirmed"]);
  });
});

describe("reminders", () => {
  it("MV-27: one reminder a day for the whole visit; «Скасувати» cancels all of it", async () => {
    const list = await visit();
    quiet();
    for (const t of ["11:00", "12:00", "13:00"]) {
      await cron(kyiv("2026-12-15", t));
      await cron(kyiv("2026-12-15", t) + MIN);
    }
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toContain("11:00–14:00");
    const tap = (data: string) =>
      call(
        api.env,
        "POST",
        "/bot/webhook",
        { update_id: Math.floor(Math.random() * 1e9), callback_query: { id: "cb", from: { is_bot: false, ...ANNA }, chat_instance: "x", data, message: { message_id: 7, date: 0, chat: { id: ANNA.id, type: "private", first_name: "А" }, text: "…" } } },
        { "X-Telegram-Bot-Api-Secret-Token": "s3cret" },
      );
    const buttons = defaultTelegram().calls.filter(isMessage).flatMap((c) => ((c.body.reply_markup as { inline_keyboard: { callback_data?: string }[][] }).inline_keyboard ?? []).flat());
    const ok = buttons.find((b) => b.callback_data?.includes(list[0]!.id))?.callback_data;
    expect(ok).toBeDefined();
    await tap(ok!);
    expect(rows().every((r) => r.client_confirmed_at !== null)).toBe(true);
  });
});
