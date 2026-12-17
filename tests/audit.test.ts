// Mistakes found by the review of stage 12 (decision 122): each test failed before its fix.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/api/context";
import { MAX_DEMO_CHANGES } from "../src/api/demoBudget";
import { PRESETS } from "../shared/types";
import { generateDemoBookings } from "../src/core/demo/synthetic";
import { takeErrors } from "../src/core/log";
import { runScheduled } from "../src/scheduler";
import { SUBREQUEST_BUDGET } from "../src/scheduler/budget";
import { canMove, knownServices } from "../webapp/src/lib/booking";
import { bookingBody, call, createTestApi, H, idemKey, kyiv, makeMember, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi, type TgUser } from "./helpers/api";
import { installFakeMono, MONO_TOKEN, type FakeMono } from "./helpers/fakeMono";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const WED = "2026-12-16";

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
  admin = api.as(ADMIN);
  anna = api.as(ANNA);
  defaultTelegram().calls.length = 0;
});
afterEach(() => {
  mono.restore();
  clock.now = () => NOW;
});

const at = (hhmm: string, date = WED) => void (clock.now = () => kyiv(date, hhmm));
const all = <T>(sql: string) => api.t.sqlite.prepare(sql).all() as T[];
const rows = () => all<{ id: string; status: string; version: number }>("select * from bookings order by start_at");
const version = (id: string) => rows().find((r) => r.id === id)!.version;
const counters = () => all<{ n: number; l: number }>("select no_show_count n, late_cancel_count l from clients")[0];
const payment = () => all<{ amount_minor: number; refund_minor: number; refund_status: string | null; status: string }>("select * from payments")[0]!;
const texts = (chat: number) => defaultTelegram().calls.filter((c) => isMessage(c) && c.body.chat_id === chat).map(shown);
const rules = async (r: object) => expect((await admin("PATCH", "/api/admin/settings", { rules: r })).status).toBe(200);
const deposit = { payment: { mode: "deposit", prepayType: "percent", prepayValue: 30 } };
const payLast = () => {
  const { body, headers } = mono.signed(mono.set([...mono.invoices.keys()].at(-1) as string, "success"));
  return call(api.env, "POST", "/pay/mono/webhook", body, headers);
};
const mark = (id: string, what: "arrived" | "no-show") => admin("POST", `/api/admin/bookings/${id}/${what}`, { version: version(id) });
const away = (id: string) =>
  admin("POST", `/api/admin/masters/${encodeURIComponent(OKSANA(tid))}/unavailable/apply`, { from: WED, to: WED, reason: "sick", decisions: [{ bookingId: id, version: version(id), action: "cancel" }] });

/** Оксана 11:00, Вікторія 12:00, Аліна 13:00. */
async function visit(): Promise<{ id: string }[]> {
  const r = await anna("POST", "/api/visits", {
    name: "Анна",
    idempotencyKey: idemKey(),
    parts: [
      { services: [SVC(tid, "manicure-classic")], master: OKSANA(tid), startAt: kyiv(WED, "11:00") },
      { services: [SVC(tid, "brow-shape")], master: "any", startAt: kyiv(WED, "12:00") },
      { services: [SVC(tid, "haircut-women")], master: "any", startAt: kyiv(WED, "13:00") },
    ],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.bookings;
}

describe("one visit is one offence", () => {
  it("RU-07: a missed visit to three masters is one no-show; taken back only with the last mark", async () => {
    const list = await visit();
    at("14:30");
    for (const b of list) await mark(b.id, "no-show");
    expect(counters()).toEqual({ n: 1, l: 0 });
    await mark(list[0]!.id, "arrived");
    expect(counters()?.n).toBe(1);
    await mark(list[1]!.id, "arrived");
    await mark(list[2]!.id, "arrived");
    expect(counters()?.n).toBe(0);
  });

  it("RU-07: its services cancelled late one by one, then the rest together → one late cancellation", async () => {
    const list = await visit();
    at("10:00");
    expect((await anna("POST", `/api/bookings/${list[0]!.id}/cancel`)).body.late).toBe(true);
    expect((await anna("POST", `/api/visits/${list[1]!.id}/cancel`)).body.late).toBe(true);
    expect(counters()).toEqual({ n: 0, l: 1 });
  });
});

describe("a booking the salon has not approved", () => {
  beforeEach(() => rules({ manualApproval: true, ...deposit }));

  it("RU-08: cancelled by the client after the deadline → all the money back, nothing is counted", async () => {
    const r = await anna("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "11:00")));
    await payLast();
    expect(rows()[0]!.status).toBe("pending_approval");
    at("10:00");
    expect((await anna("POST", `/api/bookings/${r.body.booking.id}/cancel`)).body).toMatchObject({ late: false, refundMinor: 13_500 });
    expect(counters()).toEqual({ n: 0, l: 0 });
    expect(payment().refund_status).not.toBeNull();
  });

  it("JB-11: no answer by the start of the visit → released, refunded, the client and the admin are told once", async () => {
    await visit();
    await payLast();
    defaultTelegram().calls.length = 0;
    at("10:58");
    await runScheduled(api.env, clock.now());
    expect(rows().map((r) => r.status)).toEqual(Array(3).fill("pending_approval"));
    at("11:00");
    const counter = { n: 0 };
    await runScheduled(api.env, clock.now(), counter);
    expect(counter.n).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    await runScheduled(api.env, clock.now() + MIN);
    expect(rows().map((r) => r.status)).toEqual(Array(3).fill("cancelled_salon"));
    expect(payment()).toMatchObject({ refund_minor: 48_000 });
    expect(payment().refund_status).not.toBe("requested"); // sent to the bank already
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toMatch(/^На жаль, салон не встиг підтвердити ваш запис\n[^]*480 грн/);
    expect(texts(ADMIN.id)).toHaveLength(1);
    expect(counters()).toEqual({ n: 0, l: 0 });
  });

  it("JB-11: a visit to several masters can still be declined after its start", async () => {
    const list = await visit();
    await payLast();
    at("11:05");
    expect((await admin("POST", `/api/admin/bookings/${list[0]!.id}/decline`, { version: version(list[0]!.id) })).status).toBe(200);
    expect(rows().map((r) => r.status)).toEqual(Array(3).fill("cancelled_salon"));
  });
});

describe("«Майстер не може працювати»", () => {
  beforeEach(() => rules(deposit));

  it("NT-08: an unpaid visit falls as a whole → the client hears about all of it", async () => {
    const list = await visit();
    await away(list[0]!.id);
    expect(rows().map((r) => r.status)).toEqual(Array(3).fill("cancelled_salon"));
    expect(texts(ANNA.id)).toHaveLength(1);
    expect(texts(ANNA.id)[0]).toContain("11:00–14:00");
    expect(payment().status).toBe("expired"); // the bank page is closed at once
  });

  it("PA-13: the refund leaves at once, not with the cron", async () => {
    const r = await anna("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "11:00")));
    await payLast();
    await away(r.body.booking.id);
    expect(mono.calls).toContain("cancel"); // mono: invoice/cancel is the refund
    expect(payment().refund_status).not.toBe("requested");
  });
});

describe("the daily report counts only real errors", () => {
  it("PA-14: a page that failed and then ran out, or is closed already at the bank, is not an error", async () => {
    await rules(deposit);
    await anna("POST", "/api/bookings", bookingBody(tid, kyiv(WED, "11:00")));
    const id = [...mono.invoices.keys()][0] as string;
    const hook = (status: "failure" | "expired") => {
      const { body, headers } = mono.signed(mono.set(id, status));
      return call(api.env, "POST", "/pay/mono/webhook", body, headers);
    };
    takeErrors();
    await hook("failure");
    clock.now = () => NOW + MIN;
    await hook("expired");
    expect(takeErrors()).toBe(0);
  });
});

describe("invites", () => {
  it("AC-11: opened by someone it does not fit → still good for the right person", async () => {
    const demo = createTestApi();
    const owner = demo.as(ADMIN);
    await owner("GET", "/api/me");
    const payload = new URL((await owner("POST", "/api/admin/admins/invite")).body.link).searchParams.get("start");
    const start = (u: TgUser, n: number) =>
      call(
        demo.env,
        "POST",
        "/bot/webhook",
        { update_id: n, message: { message_id: n, date: 0, chat: { id: u.id, type: "private", first_name: "x" }, from: { is_bot: false, ...u }, text: `/start ${payload}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] } },
        { "X-Telegram-Bot-Api-Secret-Token": "s3cret" },
      );
    await start(ANNA, 1);
    expect(texts(ANNA.id).at(-1)).toMatch(/^Посилання вже не дійсне/);
    await start(ADMIN, 2);
    expect(texts(ADMIN.id).at(-1)).toMatch(/^Вітаємо!/);
    await start(ADMIN, 3);
    expect(texts(ADMIN.id).at(-1)).toMatch(/^Посилання вже не дійсне/);
  });
});

describe("limits", () => {
  it("AC-12: every screen's reading and the profile have a limit", async () => {
    const codes = async (n: number, send: () => Promise<{ status: number }>) => {
      const out = new Set<number>();
      for (let i = 0; i < n; i++) out.add((await send()).status);
      return out;
    };
    expect(await codes(11, () => anna("PATCH", "/api/me", { lang: "uk" }))).toContain(429);
    expect(await codes(121, () => anna("GET", "/api/bookings/my?tab=past"))).toContain(429);
    await makeMember(api, tid, { id: 302, first_name: "О" }, "master", OKSANA(tid));
    expect(await codes(121, () => api.as({ id: 302, first_name: "О" })("GET", `/api/master/schedule?from=${WED}&to=${WED}`))).toContain(429);
  });

  it("DM-08: one visitor can't spend the day's D1 writes; the next demo day is open again", async () => {
    const demo = createTestApi();
    const me = demo.as({ id: 901, first_name: "Гість", language_code: "uk" });
    await me("GET", "/api/me");
    const before = demo.t.written.total;
    let refused = 0;
    for (let i = 0; i < 80; i++) {
      demo.limits.write.counts.clear();
      demo.limits.admin.counts.clear();
      for (const r of [await me("POST", "/api/admin/categories", { nameUk: `К${i}`, nameEn: "C", icon: "scissors" }), await me("POST", "/api/demo/reset", {})])
        if (r.status !== 201 && r.status !== 200) {
          expect(r.body.error.code).toBe("DEMO_LIMIT");
          refused++;
        }
    }
    expect(refused).toBeGreaterThan(0);
    expect(demo.t.written.total - before).toBeLessThan(15_000);
    expect((await me("GET", "/api/salon")).status).toBe(200);
    clock.now = () => NOW + 24 * H;
    demo.limits.write.counts.clear();
    await me("GET", "/api/me");
    expect((await me("POST", "/api/demo/reset", {})).status).toBe(200);
    expect(MAX_DEMO_CHANGES).toBeGreaterThanOrEqual(200); // an honest visitor never meets it
  });
});

describe("«Перенести» from an old message", () => {
  it("MV-34: only a booking before its deadline that is not waiting for the payment can be moved", () => {
    const b = { status: "confirmed" as const, cancelDeadlineAt: 1000 };
    expect(canMove(b, 999)).toBe(true);
    expect(canMove(b, 1000)).toBe(false);
    expect(canMove({ ...b, status: "pending_payment" }, 999)).toBe(false);
  });
});

describe("full walk through the app (step 4)", () => {
  const book = async (who: Caller, tenant: string, hhmm: string) => (await who("POST", "/api/bookings", bookingBody(tenant, kyiv(WED, hhmm)))).body.booking.id as string;
  const starts = (day: { morning: { startAt: number }[]; afternoon: { startAt: number }[]; evening: { startAt: number }[] }) => [...day.morning, ...day.afternoon, ...day.evening].map((s) => s.startAt);
  const slotsUrl = (svc: string, extra = "") => `/api/slots?services=${encodeURIComponent(svc)}&master=${encodeURIComponent(OKSANA(tid))}&date=${WED}${extra}`;

  it("MV-35: moving a booking, its own time is not taken: a quarter of an hour later is offered", async () => {
    const id = await book(anna, tid, "11:00");
    const svc = SVC(tid, "manicure-classic");
    expect(starts((await anna("GET", slotsUrl(svc))).body)).not.toContain(kyiv(WED, "11:15"));
    const r = await anna("GET", slotsUrl(svc, `&move=${id}`));
    expect(starts(r.body)).toContain(kyiv(WED, "11:15"));
    expect((await anna("POST", `/api/bookings/${id}/reschedule`, { startAt: kyiv(WED, "11:15") })).status).toBe(200);
    // Someone else's booking opens nothing.
    expect((await api.as({ id: 777, first_name: "Чужий" })("GET", slotsUrl(svc, `&move=${id}`))).status).toBe(404);
  });

  it("MV-35: a service hidden since can still be moved, by its booked length", async () => {
    const id = await book(anna, tid, "11:00");
    const svc = SVC(tid, "manicure-classic");
    api.t.sqlite.prepare("update services set visible = 0, duration_min = 240 where id = ?").run(svc);
    const q = `services=${encodeURIComponent(svc)}&master=${encodeURIComponent(OKSANA(tid))}&move=${id}`;
    expect((await anna("GET", `/api/slots?${q}&date=${WED}`)).status).toBe(200);
    const days = await anna("GET", `/api/availability?${q}&from=${WED}&days=3`);
    expect(days.status).toBe(200);
    expect(days.body.days[0].free).toBeGreaterThan(20);
  });

  it("NT-09: «Надіслати нагадування зараз» names the real day", async () => {
    const demo = createTestApi();
    const me = demo.as({ id: 902, first_name: "Гість", language_code: "uk" });
    const salon = (await me("GET", "/api/me")).body;
    expect(salon).toBeTruthy();
    const t = demo.t.sqlite.prepare("select id from tenants").get() as { id: string };
    const days = (await me("GET", `/api/availability?services=${encodeURIComponent(SVC(t.id, "manicure-classic"))}&master=any&from=${WED}&days=14`)).body.days as { date: string; free: number }[];
    const free = days.filter((d) => d.free > 0);
    const send = async (date: string) => {
      const d = (await me("GET", `/api/slots?services=${encodeURIComponent(SVC(t.id, "manicure-classic"))}&master=any&date=${date}`)).body;
      const r = await me("POST", "/api/bookings", { ...bookingBody(t.id, starts(d).at(-1) as number), master: "any" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      defaultTelegram().calls.length = 0;
      expect((await me("POST", `/api/admin/bookings/${r.body.booking.id}/remind-now`)).status).toBe(200);
      return texts(902)[0] as string;
    };
    const far = free.find((d) => d.date > "2026-12-18")!;
    expect(await send(far.date)).toMatch(new RegExp(`^⏰ ..?, ${Number(far.date.slice(8))} груд(ня)? о `));
    const day = free[0]!.date;
    const now = clock.now;
    clock.now = () => kyiv(day, "00:30");
    expect(await send(day)).toMatch(/^⏰ Сьогодні о /);
    clock.now = now;
  });

  it("NT-10: demo: the admin's own action shows what the master receives", async () => {
    const demo = createTestApi();
    const me = demo.as({ id: 903, first_name: "Гість", language_code: "uk" });
    await me("GET", "/api/me");
    const t = demo.t.sqlite.prepare("select id from tenants").get() as { id: string };
    const q = `services=${encodeURIComponent(SVC(t.id, "manicure-classic"))}&master=any`;
    const days = (await me("GET", `/api/availability?${q}&from=${WED}&days=14`)).body.days as { date: string; free: number }[];
    const d = (await me("GET", `/api/slots?${q}&date=${days.find((x) => x.free > 0)!.date}`)).body;
    const { booking } = (await me("POST", "/api/bookings", { ...bookingBody(t.id, starts(d)[0] as number), master: "any" })).body;
    defaultTelegram().calls.length = 0;
    await me("POST", `/api/admin/bookings/${booking.id}/cancel`, { version: (demo.t.sqlite.prepare("select version v from bookings").get() as { v: number }).v });
    const got = texts(903);
    expect(got).toHaveLength(2); // the client and the master; the admin knows what they did
    expect(got.some((x) => x.includes("Демо: так отримає майстер"))).toBe(true);
  });

  it("MV-37: moving the whole visit never offers the time it already has", async () => {
    const services = [SVC(tid, "manicure-classic"), SVC(tid, "brow-shape"), SVC(tid, "haircut-women")].join();
    const first = (await anna("GET", `/api/plans?services=${encodeURIComponent(services)}`)).body.plans[0].parts as { services: string[]; masterId: string; startAt: number }[];
    const made = await anna("POST", "/api/visits", { name: "Анна", idempotencyKey: idemKey(), parts: first.map((x) => ({ services: x.services, master: x.masterId, startAt: x.startAt })) });
    expect(made.status).toBe(201);
    const { plans } = (await anna("GET", `/api/plans?visit=${made.body.bookings[0].id}`)).body;
    expect(plans.length).toBeGreaterThan(0);
    for (const x of plans) expect(x.parts[0].startAt).not.toBe(first[0]!.startAt);
  });

  it.each(PRESETS)("DM-09: %s — no quick job crowds the made-up diary", (preset) => {
    const n = new Map<string, number>();
    const list = [1, 2, 3, 4, 5].flatMap((seed) => generateDemoBookings({ preset, tenantId: "t", seed, tz: "Europe/Kyiv", fromDate: "2026-12-14", toDate: "2027-01-10", now: NOW }));
    for (const b of list) n.set(b.services[0]!.id, (n.get(b.services[0]!.id) ?? 0) + 1);
    expect(Math.max(...n.values()) / list.length).toBeLessThan(0.33);
  });

  it("MV-36: a draft keeps only services the salon still has", () => {
    const services = [{ id: "a" }, { id: "b" }];
    expect(knownServices({ services }, ["x", "a", "y"])).toEqual(["a"]);
    expect(knownServices({ services }, ["b", "a"])).toEqual(["b", "a"]);
  });
});
