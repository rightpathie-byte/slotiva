// The queue: reminders, reviews, digests, auto-status, the developer's report (08-quality §2.5, JB-01…10).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock } from "../src/api/context";
import { logError, takeErrors } from "../src/core/log";
import { digestMoment } from "../src/core/digest";
import { couldBe, utcToLocal } from "../src/core/time";
import { reminderVerdict, reviewVerdict } from "../src/core/reminders";
import { runScheduled } from "../src/scheduler";
import { SUBREQUEST_BUDGET } from "../src/scheduler/budget";
import { saveErrors } from "../src/scheduler/errors";
import { bookingBody, call, createTestApi, kyiv, makeMember, NOW, OKSANA, productionSalon, SVC, type TestApi } from "./helpers/api";
import { defaultTelegram, isMessage, shown } from "./helpers/setup";

// These tests are about the visitor's own bookings: the made-up ones (tests/demo.test.ts) would take their time.
vi.mock("../src/core/demo/synthetic", async (original) => ({ ...(await original<typeof import("../src/core/demo/synthetic")>()), generateDemoBookings: () => [] }));

const H = 3_600_000;
const MIN = 60_000;
const TZ = "Europe/Kyiv";
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const BEN = { id: 203, first_name: "Ben", language_code: "en" };
const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const OKSANA_TG = { id: 302, first_name: "Оксана", language_code: "uk" };
const DEV = 999;
type Tg = { id: number; first_name: string; language_code: string };

let api: TestApi;
let tid: string;
let realFetch: typeof fetch;

beforeEach(async () => {
  realFetch = globalThis.fetch;
  api = createTestApi({ MODE: "production" });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  await makeMember(api, tid, OKSANA_TG, "master", OKSANA(tid));
  quiet();
  takeErrors();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  defaultTelegram().fail = null;
  clock.now = () => NOW;
});

const quiet = () => void (defaultTelegram().calls.length = 0);
const goto = (ms: number) => void (clock.now = () => ms);
async function cron(ms: number, env = api.env): Promise<number> {
  goto(ms);
  const counter = { n: 0 };
  await runScheduled(env, ms, counter);
  return counter.n;
}

interface Button { text: string; url?: string; web_app?: { url: string }; callback_data?: string }
const body = (c: { method: string; body: Record<string, unknown> }) => ({
  chatId: Number(c.body.chat_id),
  text: shown(c),
  buttons: ((c.body.reply_markup as { inline_keyboard?: Button[][] } | undefined)?.inline_keyboard ?? []).flat(),
});
const to = (id: number) => defaultTelegram().calls.filter(isMessage).map(body).filter((m) => m.chatId === id);
const edits = () => defaultTelegram().calls.filter((c) => c.method === "editMessageText").map(body);
const toast = () => String(defaultTelegram().calls.filter((c) => c.method === "answerCallbackQuery").at(-1)?.body.text ?? "");

let upd = 0;
const person = (from: Tg) => ({ is_bot: false, ...from });
const chat = (from: Tg) => ({ id: from.id, type: "private", first_name: from.first_name });
async function hook(update: Record<string, unknown>) {
  const r = await call(api.env, "POST", "/bot/webhook", { update_id: ++upd, ...update }, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" });
  expect(r.status).toBe(200);
}
const tap = (from: Tg, data: string) =>
  hook({ callback_query: { id: `cb${++upd}`, from: person(from), chat_instance: "x", data, message: { message_id: 7, date: 0, chat: chat(from), text: "…" } } });
const say = (from: Tg, text: string) =>
  hook({ message: { message_id: ++upd, date: 0, chat: chat(from), from: person(from), text, ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.length }] } : {}) } });

async function book(startAt: number, over: Record<string, unknown> = {}, who: Tg = ANNA) {
  const r = await api.as(who)("POST", "/api/bookings", bookingBody(tid, startAt, over));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  quiet();
  return r.body.booking as { id: string; version: number; startAt: number; endAt: number };
}
const jobs = (ref: string) =>
  Object.fromEntries((api.t.sqlite.prepare("select kind, status, run_at from scheduled_jobs where ref_id = ?").all(ref) as { kind: string; status: string; run_at: number }[]).map((j) => [j.kind, { status: j.status, runAt: j.run_at }]));
const row = (id: string) => api.t.sqlite.prepare("select * from bookings where id = ?").get(id) as Record<string, unknown>;
const statuses = (id: string) => Object.fromEntries(Object.entries(jobs(id)).map(([k, j]) => [k, j.status]));

const FRI = kyiv("2026-12-18", "11:00");

describe("planning", () => {
  it("JB-01: three days ahead → both reminders and the review at the right times", async () => {
    const b = await book(FRI);
    expect(jobs(b.id)).toEqual({
      reminder24: { status: "pending", runAt: FRI - 24 * H },
      reminder2: { status: "pending", runAt: FRI - 2 * H },
      review: { status: "pending", runAt: b.endAt + 2 * H },
    });
  });

  it("JB-02: 5 hours ahead → only the 2-hour reminder (E12); 1 hour → none (E13)", async () => {
    goto(FRI - 5 * H);
    expect(Object.keys(jobs((await book(FRI)).id)).sort()).toEqual(["reminder2", "review"]);
    goto(FRI + 4 * H - H);
    expect(Object.keys(jobs((await book(FRI + 4 * H)).id))).toEqual(["review"]);
  });

  it("JB-03: moved → new reminders, also after the old one was sent; the client's «confirmed» is forgotten (E14)", async () => {
    const b = await book(FRI);
    await cron(FRI - 24 * H);
    await tap(ANNA, `r:confirm:${b.id}`);
    expect(row(b.id).client_confirmed_at).toBe(FRI - 24 * H);
    const later = FRI + 4 * 24 * H;
    expect((await api.as(ANNA)("POST", `/api/bookings/${b.id}/reschedule`, { startAt: later })).status).toBe(200);
    expect(jobs(b.id).reminder24).toEqual({ status: "pending", runAt: later - 24 * H });
    expect(row(b.id).client_confirmed_at).toBeNull();
    quiet();
    await cron(FRI - 2 * H); // the old time
    expect(to(ANNA.id)).toEqual([]);
  });

  it("JB-04: cancelled → every job of the booking is cancelled, nothing is sent", async () => {
    const b = await book(FRI);
    await api.as(ANNA)("POST", `/api/bookings/${b.id}/cancel`);
    expect(new Set(Object.values(statuses(b.id)))).toEqual(new Set(["cancelled"]));
    quiet();
    await cron(FRI - 24 * H);
    expect(to(ANNA.id)).toEqual([]);
  });
});

describe("reminders", () => {
  it("MSG-R24 and MSG-R2: words and buttons in the client's language; no «Перенести» after the deadline", async () => {
    const b = await book(FRI, { services: [SVC(tid, "manicure-classic"), SVC(tid, "polish-removal")] });
    await cron(FRI - 24 * H - MIN);
    expect(to(ANNA.id)).toEqual([]);
    await cron(FRI - 24 * H);
    const r24 = to(ANNA.id);
    expect(r24).toHaveLength(1);
    expect(r24[0]!.text).toMatch(/^⏰ Завтра о 11:00 чекаємо вас у Lumi Beauty Studio\nпт, 18 грудня, 11:00–.+\n.+ \+1\nМайстер: Оксана.*\nвул\. .+\nУсе в силі\?$/);
    expect(r24[0]!.buttons.map((x) => x.text)).toEqual(["✅ Підтверджую", "Перенести", "Скасувати"]);
    expect(r24[0]!.buttons[1]!.web_app!.url).toContain(`#/go/resch_${b.id}`);
    quiet();
    await cron(FRI - 2 * H); // the deadline is 3 hours before
    expect(to(ANNA.id)[0]!.text).toMatch(/^⏰ Через 2 години чекаємо вас у Lumi Beauty Studio\nпт, 18 грудня, 11:00–.+\n.+ \+1\nМайстер: Оксана/);
    expect(to(ANNA.id)[0]!.buttons.map((x) => x.text)).toEqual(["📍 Маршрут", "Скасувати"]);

    await book(FRI + 4 * H, {}, BEN);
    await cron(FRI + 4 * H - 24 * H);
    // planned for the past: booked less than 24 h ahead
    expect(to(BEN.id)).toEqual([]);
  });

  it("JB-05: parallel cron runs → each message once", async () => {
    await book(FRI);
    await book(FRI + 4 * H, {}, BEN);
    const both = FRI - 20 * H; // Anna's is late, Ben's is on time
    goto(both);
    await Promise.all([1, 2, 3].map(() => runScheduled(api.env, both)));
    await runScheduled(api.env, both + MIN);
    expect([to(ANNA.id).length, to(BEN.id).length]).toEqual([1, 1]);
  });

  it("JB-06: 403 → bot_blocked, the job is done, no retries", async () => {
    const b = await book(FRI);
    defaultTelegram().fail = { code: 403, description: "Forbidden: bot was blocked by the user", times: 1 };
    await cron(FRI - 24 * H);
    expect(api.t.sqlite.prepare("select bot_blocked as b from users where tg_id = ?").get(ANNA.id)).toEqual({ b: 1 });
    expect(jobs(b.id).reminder24!.status).toBe("done");
    quiet();
    await cron(FRI - 24 * H + MIN);
    await cron(FRI - 2 * H);
    expect(to(ANNA.id)).toEqual([]);
  });

  it("429 and 5xx → tried again later, and arrives once (R5)", async () => {
    await book(FRI);
    defaultTelegram().fail = { code: 429, description: "Too Many Requests", retryAfter: 90, times: 1 };
    await cron(FRI - 24 * H);
    quiet();
    await cron(FRI - 24 * H + MIN);
    expect(to(ANNA.id)).toEqual([]);
    defaultTelegram().fail = { code: 502, description: "Bad Gateway", times: 1 };
    await cron(FRI - 24 * H + 2 * MIN);
    quiet();
    await cron(FRI - 24 * H + 3 * MIN);
    await cron(FRI - 24 * H + 4 * MIN);
    expect(to(ANNA.id)).toHaveLength(1);
  });

  it("JB-09: at most 16 messages per run and never more than the subrequest budget; the rest a minute later", async () => {
    const b = await book(FRI);
    const copy = api.t.sqlite;
    const cols = (copy.prepare("select name from pragma_table_info('bookings')").all() as { name: string }[]).map((c) => c.name);
    for (let i = 1; i < 20; i++) {
      const pick = cols.map((c) => (c === "id" ? `'x${i}'` : c === "idempotency_key" ? `'k${i}'` : c)).join(", ");
      copy.exec(`insert into bookings (${cols.join(", ")}) select ${pick} from bookings where id = '${b.id}'`);
      copy.exec(`insert into scheduled_jobs (id, tenant_id, kind, ref_id, run_at, status, attempts) values ('j${i}', '${tid}', 'reminder24', 'x${i}', ${FRI - 24 * H}, 'pending', 0)`);
    }
    const n = await cron(FRI - 24 * H);
    expect(to(ANNA.id).length).toBeLessThanOrEqual(16);
    expect(to(ANNA.id).length).toBeGreaterThanOrEqual(14);
    expect(n).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    await cron(FRI - 24 * H + MIN);
    expect(to(ANNA.id)).toHaveLength(20);
  });

  it("E22: too late to be true → not sent; an unconfirmed visit is not reminded of", () => {
    const v = { status: "confirmed" as const, startAt: FRI, endAt: FRI + H };
    expect(reminderVerdict("reminder24", v, FRI - 23 * H, TZ)).toBe("send");
    expect(reminderVerdict("reminder24", v, FRI - 5 * H, TZ)).toBe("skip"); // today already
    expect(reminderVerdict("reminder2", v, FRI - 90 * MIN, TZ)).toBe("send");
    expect(reminderVerdict("reminder2", v, FRI - 30 * MIN, TZ)).toBe("skip");
    expect(reminderVerdict("reminder2", v, FRI + MIN, TZ)).toBe("skip");
    expect(reminderVerdict("reminder24", { ...v, status: "pending_approval" }, FRI - 24 * H, TZ)).toBe("skip");
  });
});

describe("answers to a reminder (F-C4)", () => {
  it("«Підтверджую»: marked, thanks in a toast and in the message, the buttons go away", async () => {
    const b = await book(FRI);
    await tap(ANNA, `r:confirm:${b.id}`);
    expect(toast()).toBe("Дякуємо, чекаємо!");
    expect(row(b.id)).toMatchObject({ client_confirmed_at: NOW, version: 1 });
    expect(edits().map((m) => [m.text, m.buttons])).toEqual([["…\n\n✅ Дякуємо, чекаємо!", []]]);
  });

  it("«Скасувати» asks first; «Залишити» keeps the visit; «Скасувати запис» cancels and tells everyone", async () => {
    const b = await book(FRI);
    await tap(ANNA, `r:cancel:${b.id}`);
    expect(edits()[0]!.text).toBe("Скасувати запис на пт, 18 груд о 11:00?");
    expect(edits()[0]!.buttons.map((x) => x.callback_data)).toEqual([`r:yes:${b.id}`, `r:back:${b.id}`]);
    quiet();
    await tap(ANNA, `r:back:${b.id}`);
    expect(edits()[0]!.text).toMatch(/^Ваш найближчий запис: пт, 18 груд о 11:00, /);
    expect(row(b.id).status).toBe("confirmed");
    quiet();
    await tap(ANNA, `r:yes:${b.id}`);
    expect(row(b.id)).toMatchObject({ status: "cancelled_client", late_cancel: 0 });
    expect([to(ANNA.id).length, to(ADMIN.id).length, to(OKSANA_TG.id).length]).toEqual([1, 1, 1]);
    quiet();
    await tap(ANNA, `r:yes:${b.id}`); // an old button
    expect(toast()).toContain("Запис уже змінено");
    expect(to(ADMIN.id)).toEqual([]);
  });

  it("after the deadline the question is D-CANCEL-LATE and the cancellation is late", async () => {
    const b = await book(FRI);
    goto(FRI - 2 * H);
    await tap(ANNA, `r:cancel:${b.id}`);
    expect(edits()[0]!.text).toBe("До візиту менше 3 год. Скасувати запис? Будь ласка, наступного разу скасовуйте раніше.");
    await tap(ANNA, `r:yes:${b.id}`);
    expect(row(b.id)).toMatchObject({ status: "cancelled_client", late_cancel: 1 });
  });

  it("somebody else's booking cannot be confirmed or cancelled", async () => {
    const b = await book(FRI);
    await tap(BEN, `r:confirm:${b.id}`);
    await tap(BEN, `r:yes:${b.id}`);
    expect(row(b.id)).toMatchObject({ status: "confirmed", client_confirmed_at: null });
  });
});

describe("auto-status and reviews", () => {
  it("JB-10: completed an hour after the end; a no-show stays a no-show", async () => {
    const a = await book(FRI);
    const c = await book(FRI + 4 * H, {}, BEN);
    goto(c.endAt);
    const v = row(c.id).version;
    expect((await api.as(ADMIN)("POST", `/api/admin/bookings/${c.id}/no-show`, { version: v })).status).toBe(200);
    await cron(a.endAt + H - MIN);
    expect(row(a.id).status).toBe("confirmed");
    await cron(a.endAt + H);
    await cron(c.endAt + 2 * H);
    expect([row(a.id).status, row(c.id).status]).toEqual(["completed", "no_show"]);
  });

  it("JB-08: a review is asked for only after a completed visit, once", async () => {
    const a = await book(FRI);
    const gone = await book(FRI + 4 * H, {}, BEN);
    goto(gone.endAt);
    await api.as(ADMIN)("POST", `/api/admin/bookings/${gone.id}/no-show`, { version: row(gone.id).version });
    quiet();
    await cron(a.endAt + 2 * H);
    await cron(gone.endAt + 2 * H);
    await cron(gone.endAt + 3 * H);
    expect(to(BEN.id)).toEqual([]);
    const asked = to(ANNA.id);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.text).toMatch(/^Як вам візит до Оксана.*\? Оцініть від 1 до 5/);
    expect(asked[0]!.buttons.map((x) => x.text)).toEqual(["⭐ 1", "⭐ 2", "⭐ 3", "⭐ 4", "⭐ 5"]);

    // «Не прийшов» was a mistake → asked after all
    goto(gone.endAt + 4 * H);
    await api.as(ADMIN)("POST", `/api/admin/bookings/${gone.id}/arrived`, { version: row(gone.id).version });
    await cron(gone.endAt + 4 * H + MIN);
    expect(to(BEN.id)).toHaveLength(1);
  });

  it("the verdict: waits for the auto-status, not a day later, not twice", () => {
    const v = { status: "confirmed" as const, startAt: FRI, endAt: FRI + H, reviewed: false };
    expect(reviewVerdict(v, FRI + H, FRI + H)).toEqual({ later: FRI + 2 * H }); // reviewDelayH = 0
    expect(reviewVerdict({ ...v, status: "completed" }, FRI + 3 * H, FRI + 3 * H)).toBe("send");
    expect(reviewVerdict({ ...v, status: "completed" }, FRI + 3 * H, FRI + 28 * H)).toBe("skip");
    expect(reviewVerdict({ ...v, status: "completed", reviewed: true }, FRI, FRI)).toBe("skip");
    for (const status of ["no_show", "cancelled_client", "cancelled_salon", "expired"] as const) expect(reviewVerdict({ ...v, status }, FRI, FRI)).toBe("skip");
  });

  async function visited() {
    const b = await book(FRI);
    await cron(b.endAt + 2 * H);
    quiet();
    return b;
  }
  const review = (id: string) => api.t.sqlite.prepare("select rating, comment from reviews where booking_id = ?").get(id);

  it("5★ → thanks, then one text message is the comment; the next one is ordinary text", async () => {
    const b = await visited();
    await tap(ANNA, `rv:${b.id}:5`);
    expect(edits()[0]!.text).toMatch(/^Дякуємо! Якщо хочете, напишіть у відповідь пару слів для майстра/);
    expect(edits()[0]!.buttons.map((x) => x.text)).toEqual(["Записатися знову", "Пропустити"]);
    await tap(ANNA, `rv:${b.id}:1`); // the second tap changes nothing
    await say(ANNA, "/help");
    quiet();
    await say(ANNA, "Дуже гарно!");
    expect(review(b.id)).toEqual({ rating: 5, comment: "Дуже гарно!" });
    expect(to(ANNA.id).map((m) => m.text)).toEqual(["Дякуємо, передали!"]);
    expect(to(ADMIN.id)).toEqual([]);
    quiet();
    await say(ANNA, "Ще щось");
    expect(to(ANNA.id)[0]!.text).toContain("Я поки вмію лише записувати");
    expect(review(b.id)).toEqual({ rating: 5, comment: "Дуже гарно!" });
  });

  it("2★ → sorry, the admin hears at once and again with the comment", async () => {
    const b = await visited();
    await tap(ANNA, `rv:${b.id}:2`);
    expect(edits()[0]!.text).toMatch(/^Шкода, що візит не був ідеальним/);
    expect(to(ADMIN.id)[0]!.text).toMatch(/^⚠️ Відгук 2★: Олена\nМайстер: Оксана/);
    quiet();
    await say(ANNA, "Довго <чекала>");
    expect(to(ADMIN.id)[0]!.text).toContain("«Довго &lt;чекала&gt;»");
  });

  it("«Пропустити», or 24 hours → text is no longer a comment", async () => {
    const b = await visited();
    await tap(ANNA, `rv:${b.id}:4`);
    await tap(ANNA, `rvs:${b.id}`);
    expect(edits().at(-1)!.text).toBe("Добре! Дякуємо за оцінку.");
    await say(ANNA, "текст");
    expect(review(b.id)).toEqual({ rating: 4, comment: null });

    api.t.sqlite.exec("delete from reviews");
    await tap(ANNA, `rv:${b.id}:4`);
    goto(clock.now() + 24 * H + MIN);
    await say(ANNA, "запізно");
    expect(review(b.id)).toEqual({ rating: 4, comment: null });
  });

  it("only the client, only a completed visit", async () => {
    const b = await book(FRI);
    await tap(ANNA, `rv:${b.id}:5`);
    await cron(b.endAt + 2 * H);
    await tap(BEN, `rv:${b.id}:1`);
    expect(review(b.id)).toBeUndefined();
  });
});

describe("JB-07: the master's digest", () => {
  it("20:00 by the salon's clock, winter and summer; a little late is fine, hours are not", () => {
    expect(digestMoment(Date.UTC(2026, 11, 17, 18, 0), TZ, "20:00")).toBe(Date.UTC(2026, 11, 17, 18, 0));
    expect(digestMoment(Date.UTC(2026, 6, 17, 17, 0), TZ, "20:00")).toBe(Date.UTC(2026, 6, 17, 17, 0));
    expect(digestMoment(Date.UTC(2026, 6, 17, 20, 0), TZ, "20:00")).toBeNull(); // 20:00 UTC
    expect(digestMoment(Date.UTC(2026, 11, 17, 19, 30), TZ, "20:00")).toBe(Date.UTC(2026, 11, 17, 18, 0));
    expect(digestMoment(Date.UTC(2026, 11, 17, 12, 0), TZ, "20:00")).toBeNull();
  });

  it("tomorrow's confirmed visits of that master, once an evening; an empty day says so", async () => {
    await book(FRI + 2 * H, {}, BEN);
    await book(FRI);
    const cancelled = await book(FRI + 5 * H);
    await api.as(ANNA)("POST", `/api/bookings/${cancelled.id}/cancel`);
    await book(FRI, { master: `${tid}:m:viktoriia`, services: [SVC(tid, "brow-shape")] }, BEN);
    quiet();
    const eve = kyiv("2026-12-17", "20:00");
    await cron(eve - 5 * MIN);
    await cron(eve - MIN);
    expect(to(OKSANA_TG.id)).toEqual([]);
    await cron(eve);
    await cron(eve + MIN);
    await cron(eve + 5 * MIN);
    const got = to(OKSANA_TG.id);
    expect(got).toHaveLength(1);
    const lines = got[0]!.text.split("\n");
    expect(lines[0]).toBe("📋 Завтра, пт, 18 грудня: 2 записи");
    expect(lines[1]).toMatch(/^11:00 — Олена, /);
    expect(lines[2]).toMatch(/^13:00 — Олена, /);
    expect(lines).toHaveLength(3);
    quiet();
    await cron(eve + 24 * H);
    expect(to(OKSANA_TG.id).map((m) => m.text)).toEqual(["Завтра записів немає. Гарного вечора!"]);
    expect(api.t.sqlite.prepare("select count(*) as n from scheduled_jobs where kind = 'digest'").get()).toEqual({ n: 1 });
  });

  it("demo: only visitors active in the last 24 hours", async () => {
    const demo = createTestApi();
    await demo.as(ANNA)("GET", "/api/me");
    await demo.as(BEN)("GET", "/api/me");
    const eve = kyiv("2026-12-17", "20:00");
    demo.t.sqlite.prepare("update tenants set last_active_at = ?").run(eve - 48 * H);
    demo.t.sqlite.prepare("update tenants set last_active_at = ? where owner_tg_id = ?").run(eve - H, ANNA.id);
    quiet();
    await cron(eve, demo.env);
    expect(to(BEN.id)).toEqual([]);
    expect(to(ANNA.id).map((m) => m.text)).toEqual(["Завтра записів немає. Гарного вечора!\n\nДемо: так отримає майстер."]);
  });
});

describe("the developer's report (F-D6)", () => {
  const nine = kyiv("2026-12-18", "09:00");
  const env = (over = {}) => Object.assign(api.env, { DEV_TELEGRAM_ID: String(DEV), ...over });

  it("09:00 Kyiv time, once, about yesterday: bookings, payments, errors", async () => {
    goto(kyiv("2026-12-17", "00:10"));
    await book(FRI + 24 * H);
    const bad = await book(FRI + 27 * H);
    api.t.sqlite
      .prepare("insert into payments (id, tenant_id, booking_id, provider, kind, amount_minor, status, refunded_minor, created_at, updated_at) values ('p', ?, ?, 'mono', 'deposit', 120000, 'success', 0, ?, 0)")
      .run(tid, bad.id, kyiv("2026-12-17", "23:50"));
    logError("api", new Error("x"));
    logError("api", new Error("y"));
    await saveErrors(api.env, clock.now());
    await saveErrors(api.env, clock.now()); // nothing new
    quiet();
    await cron(nine - MIN, env());
    expect(to(DEV)).toEqual([]);
    await Promise.all([runScheduled(env(), nine), runScheduled(env(), nine)]);
    await cron(nine + MIN, env());
    expect(to(DEV).map((m) => m.text.replace(/ /g, " "))).toEqual(["📊 Slotiva, чт, 17 груд\nЗаписи: 2\nОплати: 1 на 1 200 грн\nПомилки: 2\nD1: ліміти не підключено"]);
  });

  it("D1 usage of the last UTC day from Cloudflare; a failure there does not stop the report", async () => {
    let asked: { url: string; auth: string | null; vars: unknown } | null = null;
    let answer: unknown = { data: { viewer: { accounts: [{ d1AnalyticsAdaptiveGroups: [{ sum: { rowsRead: 310_000, rowsWritten: 4210 } }] }] } }, errors: null };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("api.cloudflare.com")) return realFetch(input, init);
      asked = { url: String(input), auth: new Headers(init?.headers).get("Authorization"), vars: JSON.parse(String(init?.body)).variables };
      return new Response(JSON.stringify(answer));
    }) as typeof fetch;
    const e = env({ CF_ACCOUNT_ID: "acc", CF_ANALYTICS_TOKEN: "tok" });
    await cron(nine, e);
    expect(asked).toMatchObject({ auth: "Bearer tok", vars: { account: "acc", day: "2026-12-17" } });
    expect(to(DEV)[0]!.text.replace(/ /g, " ")).toContain("D1: записано 4 210 з 100 000 (4%), прочитано 310 000 з 5 000 000 (6%)");
    quiet();
    answer = { data: null, errors: [{ message: "not authorized" }] };
    await cron(nine + 24 * H, e);
    expect(to(DEV)[0]!.text).toContain("D1: аналітика Cloudflare не відповіла");
  });

  it("without DEV_TELEGRAM_ID nothing is sent or written; Telegram down → sent a minute later", async () => {
    await cron(nine, env({ DEV_TELEGRAM_ID: "" }));
    expect(api.t.sqlite.prepare("select count(*) as n from daily_stats").get()).toEqual({ n: 0 });
    defaultTelegram().fail = { code: 502, description: "Bad Gateway", times: 1 };
    await cron(nine, env());
    quiet();
    await cron(nine + MIN, env());
    expect(to(DEV)).toHaveLength(1);
  });
});

describe("«Надіслати нагадування зараз» (F-D5)", () => {
  it("demo: MSG-R24 comes at once, the planned one stays; not in production", async () => {
    const demo = createTestApi();
    const me = demo.as(ANNA);
    await me("GET", "/api/me");
    const salon = (demo.t.sqlite.prepare("select id from tenants").get() as { id: string }).id;
    const b = (await me("POST", "/api/bookings", bookingBody(salon, FRI))).body.booking;
    quiet();
    expect((await me("POST", `/api/admin/bookings/${b.id}/remind-now`)).status).toBe(200);
    expect(to(ANNA.id)[0]!.text).toMatch(/^⏰ пт, 18 грудня о 11:00/); // not «завтра»: the visit is in two days
    expect(to(ANNA.id)[0]!.buttons).toHaveLength(3);
    expect(demo.t.sqlite.prepare("select status from scheduled_jobs where kind = 'reminder24'").get()).toEqual({ status: "pending" });
    await me("POST", `/api/bookings/${b.id}/cancel`);
    expect((await me("POST", `/api/admin/bookings/${b.id}/remind-now`)).status).toBe(422);

    const p = await book(FRI);
    expect((await api.as(ADMIN)("POST", `/api/admin/bookings/${p.id}/remind-now`)).status).toBe(404);
  });
});

describe("JB-12: an empty minute is cheap", () => {
  it("nothing to do → one or two queries, and the time zone data is not touched", async () => {
    const api2 = createTestApi({ MODE: "demo", DEV_TELEGRAM_ID: "1", DEFAULT_TIMEZONE: "Europe/Warsaw" }); // a zone no other test has loaded;
    const at = Date.UTC(2026, 11, 15, 10, 1);
    api2.t.sqlite.prepare("insert into daily_stats (day, errors, reported_at) values ('2026-12-14', 0, ?)").run(at - 3 * H);
    const counter = { n: 0 };
    const zone = vi.spyOn(Intl, "DateTimeFormat");
    await runScheduled(api2.env, at, counter);
    expect(counter.n).toBe(1);
    await runScheduled(api2.env, at + 4 * MIN, (counter.n = 0, counter)); // every fifth minute looks for digests as well
    expect(counter.n).toBe(2);
    expect(zone).not.toHaveBeenCalled();
    zone.mockRestore();
  });

  it("couldBe never says «no» when the exact clock says «yes»", () => {
    for (const tz of ["Europe/Kyiv", "Asia/Kolkata", "America/New_York"])
      for (const day of [Date.UTC(2026, 0, 15), Date.UTC(2026, 2, 29), Date.UTC(2026, 6, 15), Date.UTC(2026, 9, 25)])
        for (let m = 0; m < 1440; m += 5) {
          const now = day + m * MIN;
          const { minute } = utcToLocal(now, tz);
          for (const [from, to] of [[240, 420], [1195, 1320], [1430, 1560]] as const)
            if ((minute >= from && minute < to) || (minute + 1440 >= from && minute + 1440 < to)) expect(couldBe(now, tz, from, to), `${tz} ${minute}`).toBe(true);
        }
    // Kyiv: noon is surely not the hour of the cleaning.
    expect(couldBe(Date.UTC(2026, 11, 15, 10), "Europe/Kyiv", 240, 420)).toBe(false);
  });
});
