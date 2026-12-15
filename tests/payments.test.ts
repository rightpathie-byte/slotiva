// Online payments (08-quality §2.6): the signature, the one function that applies a status, reconciliation, refunds.
import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/api/context";
import { derToRawEcdsa } from "../src/core/crypto";
import { cancellationOutcome } from "../src/core/rules";
import type { ProviderState } from "../src/pay/provider";
import { decide, type PaymentView } from "../src/pay/state";
import { runScheduled } from "../src/scheduler";
import { SUBREQUEST_BUDGET } from "../src/scheduler/budget";
import { clockLeft, payStage } from "../webapp/src/lib/payment";
import { bookingBody, call, createTestApi, kyiv, makeMember, MIN, NOW, OKSANA, productionSalon, SVC, type Caller, type TestApi } from "./helpers/api";
import { installFakeMono, MONO_TOKEN, type FakeMono } from "./helpers/fakeMono";
import { defaultTelegram } from "./helpers/setup";

const ADMIN = { id: 301, first_name: "Адмін", language_code: "uk" };
const ANNA = { id: 201, first_name: "Анна", language_code: "uk" };
const IRA = { id: 202, first_name: "Іра", language_code: "uk" };
const TUE = "2026-12-15";
/** 30% of 450 грн. */
const PREPAY = 13_500;

let mono: FakeMono;
let api: TestApi;
let tid: string;
let admin: Caller;
let anna: Caller;

beforeEach(async () => {
  mono = installFakeMono();
  api = createTestApi({ MODE: "production", MONO_TOKEN });
  tid = (await productionSalon(api)).id;
  await makeMember(api, tid, ADMIN, "admin");
  admin = api.as(ADMIN);
  anna = api.as(ANNA);
  await anna("GET", "/api/me");
  expect((await admin("PATCH", "/api/admin/settings", { rules: { payment: { mode: "deposit", prepayType: "percent", prepayValue: 30 } } })).status).toBe(200);
  defaultTelegram().calls.length = 0;
});
afterEach(() => {
  mono.restore();
  clock.now = () => NOW;
});

const at = (ms: number) => void (clock.now = () => NOW + ms);
const payments = () => api.t.db.query.payments.findMany();
const payment = async () => (await payments())[0]!;
const booking = async (id: string) => (await api.t.db.query.bookings.findMany()).find((b) => b.id === id)!;
const job = async (id: string, kind: string) => (await api.t.db.query.scheduledJobs.findMany()).find((j) => j.refId === id && j.kind === kind);
const texts = (chat?: number) =>
  defaultTelegram()
    .calls.filter((c) => c.method === "sendMessage" && (chat === undefined || c.body.chat_id === chat))
    .map((c) => String(c.body.text).replace(/\u00a0/g, " "));

async function book(who: Caller = anna, hhmm = "12:00", over: Record<string, unknown> = {}) {
  const r = await who("POST", "/api/bookings", bookingBody(tid, kyiv(TUE, hhmm), over));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { id: r.body.booking.id as string, pageUrl: r.body.payment.pageUrl as string, invoice: [...mono.invoices.keys()].pop() as string };
}
const hook = (state: unknown) => {
  const { body, headers } = mono.signed(state);
  return call(api.env, "POST", "/pay/mono/webhook", body, headers);
};
const pay = (invoice: string, over = {}) => hook(mono.set(invoice, "success", over));
const poll = (id: string) => anna("GET", `/api/bookings/${id}/payment`);
const cron = () => runScheduled(api.env, clock.now());
const count = (op: string) => mono.calls.filter((c) => c === op).length;

describe("signature", () => {
  const raw = (der: string) => {
    const b = derToRawEcdsa(Buffer.from(der, "hex"));
    return b ? Buffer.from(b).toString("hex") : null;
  };
  const r = "11".repeat(32);
  const s = "22".repeat(32);

  it("PA-03: derToRawEcdsa — known DER signatures → 64 bytes r‖s", () => {
    expect(raw(`30440220${r}0220${s}`)).toBe(r + s);
    // A high first bit → a leading zero in DER; a short number → fewer bytes: both become exactly 32.
    const high = "ff".repeat(32);
    expect(raw(`3045022100${high}0220${s}`)).toBe(high + s);
    expect(raw(`30250220${r}020105`)).toBe(r + "05".padStart(64, "0"));
  });

  it("PA-03: WebCrypto accepts converted signatures of every length", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const key = await crypto.subtle.importKey("spki", publicKey.export({ type: "spki", format: "der" }), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const lengths = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const data = Buffer.from(`m${i}`);
      const der = sign("sha256", data, privateKey);
      lengths.add(der.length);
      expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRawEcdsa(der)!, data)).toBe(true);
    }
    expect(lengths.size).toBeGreaterThan(1);
  });

  it("PA-03: garbage is not a signature", () => {
    for (const bad of ["", "00", "3044", `30440220${r}0320${s}`, `30460222${"11".repeat(34)}0220${s}`, `30450220${r}0220${s}00`]) expect(raw(bad), bad).toBeNull();
  });
});

describe("webhook", () => {
  it("C-07: the invoice — the sum from the booking, 15 minutes, our addresses", async () => {
    const b = await book();
    expect(b.pageUrl).toBe("https://pay.mbnk.biz/inv1");
    expect(mono.created[0]).toMatchObject({
      amount: PREPAY,
      ccy: 980,
      validity: 900,
      paymentType: "debit",
      webHookUrl: "https://slotiva.example.workers.dev/pay/mono/webhook",
      redirectUrl: `https://slotiva.example.workers.dev/pay/return?b=${b.id}&l=uk`,
      merchantPaymInfo: { reference: (await payment()).id, destination: "Передоплата: Манікюр класичний, вт, 15 груд 12:00" },
    });
    expect(texts()).toEqual([]); // nobody hears of an unpaid booking
  });

  it("PA-01: a valid signature → paid, booking confirmed, client and admin told", async () => {
    const b = await book();
    expect((await pay(b.invoice)).status).toBe(200);
    expect(await payment()).toMatchObject({ status: "success", providerModifiedAt: NOW });
    expect((await booking(b.id)).status).toBe("confirmed");
    expect((await job(b.id, "expire_payment"))?.status).toBe("cancelled");
    expect((await job(b.id, "reminder24"))?.status).toBe("pending");
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Передоплату 135 грн отримано, на місці: 315 грн")]);
    expect(texts(ADMIN.id)).toEqual(["💳 Оплата 135 грн: Олена, вт, 15 груд 12:00"]);
  });

  it("PA-02: a wrong, missing or foreign signature → 401, nothing changes", async () => {
    const b = await book();
    const state = { ...mono.invoices.get(b.invoice), status: "success" };
    const { body, headers } = mono.signed(state);
    const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const tries: [string, Record<string, string>][] = [
      [body.replace("13500", "13501"), headers],
      [body, {}],
      [body, { "X-Sign": "not base64!" }],
      [body, mono.signed(state, stranger).headers],
    ];
    for (const [text, h] of tries) expect((await call(api.env, "POST", "/pay/mono/webhook", text, h)).status).toBe(401);
    expect((await payment()).status).toBe("created");
    expect((await booking(b.id)).status).toBe("pending_payment");
    expect(await api.t.db.query.paymentEvents.findMany()).toEqual([]);
    expect(count("pubkey")).toBe(1); // forged requests do not make us ask mono for the key each time
  });

  it("PA-04: mono changed its key → it is read again once, and the signature fits", async () => {
    const b = await book();
    await hook(mono.set(b.invoice, "processing"));
    mono.rotateKey();
    at(5 * MIN);
    expect((await pay(b.invoice)).status).toBe(200);
    expect(count("pubkey")).toBe(2);
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("mono does not give the key → 503 (it will repeat), not 401", async () => {
    const b = await book();
    mono.fail.pubkey = 500;
    expect((await pay(b.invoice)).status).toBe(503);
    delete mono.fail.pubkey;
    expect((await hook(mono.invoices.get(b.invoice))).status).toBe(200);
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("PA-05: the same webhook three times, also at once → handled once", async () => {
    const b = await book();
    const state = mono.set(b.invoice, "success");
    const all = await Promise.all([hook(state), hook(state), hook(state)]);
    expect(all.map((x) => x.status)).toEqual([200, 200, 200]);
    expect(await api.t.db.query.paymentEvents.findMany()).toHaveLength(1);
    expect(texts(ANNA.id)).toHaveLength(1);
    expect((await booking(b.id)).version).toBe(2);
  });

  it("PA-05: handling broke midway → 500, and mono's repeat is handled", async () => {
    const b = await book();
    const state = mono.set(b.invoice, "success");
    api.t.sqlite.exec("create trigger broken before update on payments begin select raise(abort, 'boom'); end");
    expect((await hook(state)).status).toBe(500);
    api.t.sqlite.exec("drop trigger broken");
    expect((await hook(state)).status).toBe(200);
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("PA-06: success, then an older processing → stays success", async () => {
    const b = await book();
    const old = { ...mono.invoices.get(b.invoice), status: "processing", modifiedDate: new Date(NOW + 1000).toISOString() };
    await pay(b.invoice, { modifiedDate: new Date(NOW + 2000).toISOString() });
    expect((await hook(old)).status).toBe(200);
    expect(await payment()).toMatchObject({ status: "success", providerModifiedAt: NOW + 2000 });
  });

  it("PA-06: processing and success with the same time → success, and it stays (decision 75)", async () => {
    const b = await book();
    await hook(mono.set(b.invoice, "processing"));
    expect((await payment()).status).toBe("processing");
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("confirmed");
    const second = await book(api.as(IRA), "15:00");
    await pay(second.invoice);
    await hook({ ...mono.invoices.get(second.invoice), status: "processing" });
    expect((await payments()).map((p) => p.status)).toEqual(["success", "success"]);
  });

  it("PA-07: another sum or currency → not confirmed, the admin is warned once", async () => {
    const b = await book();
    expect((await pay(b.invoice, { amount: 100 })).status).toBe(200);
    expect((await payment()).status).toBe("failure");
    at(1000);
    await pay(b.invoice, { amount: PREPAY, ccy: 840 });
    expect((await booking(b.id)).status).toBe("pending_payment");
    expect(texts(ADMIN.id)).toEqual([expect.stringContaining("Надійшла неочікувана сума 1 грн")]);
    expect(texts(ANNA.id)).toEqual([]);
  });

  it("an invoice that is not ours → 200; another provider's address → 404", async () => {
    expect((await hook({ invoiceId: "alien", status: "success", amount: 1, ccy: 980 })).status).toBe(200);
    expect((await call(api.env, "POST", "/pay/liqpay/webhook", "{}")).status).toBe(404);
  });

  it("manual approval: paid → waits for the salon; declined → the money goes back", async () => {
    await admin("PATCH", "/api/admin/settings", { rules: { manualApproval: true } });
    const b = await book();
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("pending_approval");
    expect(texts(ANNA.id)).toEqual([]);
    expect((await admin("POST", `/api/admin/bookings/${b.id}/decline`, { version: 2 })).status).toBe(200);
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Передоплату 135 грн повернемо.")]);
    expect((await payment()).refundStatus).toBe("processing");
  });
});

describe("failed and late payments", () => {
  it("E4: MSG-PAY-FAIL with the same page; a second try on it succeeds", async () => {
    const b = await book();
    at(3 * MIN);
    await hook(mono.set(b.invoice, "failure"));
    const [msg] = defaultTelegram().calls.filter((c) => c.body.chat_id === ANNA.id);
    expect(msg?.body.text).toContain("Час за вами ще 12 хв.");
    expect(JSON.stringify(msg?.body.reply_markup)).toContain(b.pageUrl);
    expect(JSON.stringify(msg?.body.reply_markup)).toContain(`pay:onsite:${b.id}`);
    expect((await poll(b.id)).body).toMatchObject({ bookingStatus: "pending_payment", paymentStatus: "failure", canPayOnsite: true, pageUrl: b.pageUrl, holdLeftMs: 12 * MIN });
    expect((await anna("POST", `/api/bookings/${b.id}/pay`)).body.pageUrl).toBe(b.pageUrl);
    at(4 * MIN);
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("PA-12: «Оплачу на місці» after a failure → confirmed, the invoice is cancelled", async () => {
    const b = await book();
    expect((await anna("POST", `/api/bookings/${b.id}/pay-onsite`)).body.error.code).toBe("PREPAY_REQUIRED"); // no failure yet
    await hook(mono.set(b.invoice, "failure"));
    await api.as(IRA)("GET", "/api/me");
    expect((await api.as(IRA)("POST", `/api/bookings/${b.id}/pay-onsite`)).status).toBe(404);
    const r = await anna("POST", `/api/bookings/${b.id}/pay-onsite`);
    expect(r.body.booking).toMatchObject({ status: "confirmed", paymentMode: "onsite", prepayMinor: 0 });
    expect(mono.invoices.get(b.invoice)?.status).toBe("expired");
    expect((await job(b.id, "expire_payment"))?.status).toBe("cancelled");
    expect(texts(ANNA.id).at(-1)).toContain("Оплата на місці: 450 грн");
  });

  it("PA-12: the same from the bot button", async () => {
    const b = await book();
    await hook(mono.set(b.invoice, "failure"));
    const from = { id: ANNA.id, is_bot: false, first_name: "Анна", language_code: "uk" };
    const update = { update_id: 1, callback_query: { id: "1", from, chat_instance: "x", data: `pay:onsite:${b.id}`, message: { message_id: 5, date: 1, chat: { id: ANNA.id, type: "private", first_name: "Анна" }, text: "…" } } };
    expect((await call(api.env, "POST", "/bot/webhook", update, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" })).status).toBe(200);
    expect(await booking(b.id)).toMatchObject({ status: "confirmed", paymentMode: "onsite" });
  });

  it("PA-12: not offered for a full payment or over the no-show threshold", async () => {
    const b = await book();
    await hook(mono.set(b.invoice, "failure"));
    api.t.sqlite.exec("update clients set no_show_count = 2");
    expect((await poll(b.id)).body.canPayOnsite).toBe(false);
    api.t.sqlite.exec("update clients set no_show_count = 0");
    api.t.sqlite.exec("update bookings set payment_mode = 'full'");
    expect((await poll(b.id)).body.canPayOnsite).toBe(false);
    expect((await anna("POST", `/api/bookings/${b.id}/pay-onsite`)).body.error.code).toBe("PREPAY_REQUIRED");
  });

  it("not paid in 15 minutes → expired, the bank page is closed, MSG-PAY-EXPIRED, the time is free", async () => {
    const b = await book();
    at(14 * MIN);
    await cron();
    expect((await booking(b.id)).status).toBe("pending_payment");
    at(15 * MIN);
    await cron();
    expect((await booking(b.id)).status).toBe("expired");
    expect((await payment()).status).toBe("expired");
    expect(mono.invoices.get(b.invoice)?.status).toBe("expired");
    expect((await job(b.id, "reminder24"))?.status).toBe("cancelled");
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Ми не дочекалися оплати")]);
    at(16 * MIN);
    await cron();
    expect(texts(ANNA.id)).toHaveLength(1);
    await book(api.as(IRA));
  });

  it("the end of the hold is noticed by S-PAY-WAIT itself, without the cron", async () => {
    const b = await book();
    at(15 * MIN + 1000);
    expect((await poll(b.id)).body).toMatchObject({ bookingStatus: "expired", pageUrl: null, holdLeftMs: 0, refunding: false });
    await cron();
    expect(texts(ANNA.id)).toHaveLength(1);
  });

  it("PA-10: expire_payment asks mono first: paid there → confirmed, not expired", async () => {
    const b = await book();
    mono.set(b.invoice, "success"); // the webhook was lost
    at(15 * MIN);
    await cron();
    expect((await booking(b.id)).status).toBe("confirmed");
    expect((await job(b.id, "reminder24"))?.status).toBe("pending");
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Записали вас")]);
  });

  it("PA-10: mono does not answer at the end of the hold → asked again for 5 minutes, then released", async () => {
    const b = await book();
    mono.fail.status = 0;
    for (let m = 15; m < 20; m++) {
      at(m * MIN);
      await cron();
      expect((await booking(b.id)).status, `${m}`).toBe("pending_payment");
    }
    at(20 * MIN);
    await cron();
    expect((await booking(b.id)).status).toBe("expired");
  });

  it("PA-08: paid after the release, the time is still free → confirmed with its reminders", async () => {
    const b = await book();
    at(15 * MIN);
    await cron();
    defaultTelegram().calls.length = 0;
    at(16 * MIN);
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("confirmed");
    expect((await payment()).refundStatus).toBeNull();
    expect((await job(b.id, "reminder24"))?.status).toBe("pending");
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Записали вас")]);
  });

  it.each(["released", "not released yet"])("PA-08: paid late (%s), the time is taken → refunded at once, both are told", async (state) => {
    const b = await book();
    at(15 * MIN);
    if (state === "released") await cron();
    await book(api.as(IRA));
    defaultTelegram().calls.length = 0;
    at(16 * MIN);
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("expired");
    const p = (await payments()).find((x) => x.bookingId === b.id)!;
    expect(p).toMatchObject({ status: "success", refundStatus: "processing", refundExtRef: `rf_${p.id}_1` });
    expect(mono.invoices.get(b.invoice)?.cancelList).toEqual([{ status: "processing", extRef: `rf_${p.id}_1`, amount: PREPAY }]);
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Оплата надійшла, але час уже зайняли.")]);
    expect(texts(ADMIN.id)).toEqual(["↩️ Повернення 135 грн: Олена"]);
    expect((await poll(b.id)).body).toMatchObject({ bookingStatus: "expired", refunding: true });
    await cron();
    expect(texts(ANNA.id)).toHaveLength(1);
  });

  it("PA-08: the master is away at that time → refunded too", async () => {
    const b = await book();
    at(15 * MIN);
    await cron();
    api.t.sqlite.prepare("insert into time_off (id, tenant_id, master_id, start_at, end_at, kind) values ('o1', ?, ?, ?, ?, 'sick')").run(tid, OKSANA(tid), kyiv(TUE, "09:00"), kyiv(TUE, "18:00"));
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("expired");
    expect((await payment()).refundStatus).toBe("processing");
  });
});

describe("reconciliation", () => {
  it("PA-11: S-PAY-WAIT asks mono at most every 5 s per payment", async () => {
    const b = await book();
    await Promise.all([poll(b.id), poll(b.id)]);
    expect(count("status")).toBe(1);
    at(3000);
    await poll(b.id);
    expect(count("status")).toBe(1);
    at(6000);
    mono.set(b.invoice, "success");
    expect((await poll(b.id)).body).toMatchObject({ bookingStatus: "confirmed", paymentStatus: "success" });
    expect(count("status")).toBe(2);
    at(MIN);
    await poll(b.id);
    expect(count("status")).toBe(2); // nothing more to learn
    expect((await api.as(IRA)("GET", `/api/bookings/${b.id}/payment`)).status).toBe(404);
  });

  it("a lost webhook: the cron asks after 2 minutes, then once a minute", async () => {
    const b = await book();
    at(MIN);
    await cron();
    expect(count("status")).toBe(0);
    at(2 * MIN);
    await cron();
    at(2.5 * MIN);
    await cron();
    expect(count("status")).toBe(1);
    mono.set(b.invoice, "success");
    at(3 * MIN);
    await cron();
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("429 from mono → quietly waits for the next run", async () => {
    const b = await book();
    mono.fail.status = 429;
    at(2 * MIN);
    await cron();
    expect((await payment()).status).toBe("created");
    delete mono.fail.status;
    mono.set(b.invoice, "success");
    at(3 * MIN);
    await cron();
    expect((await payment()).status).toBe("success");
  });

  it("one run never spends more than the free plan's 50 subrequests; the rest is done by the next ones", async () => {
    const list: Awaited<ReturnType<typeof book>>[] = [];
    for (const [i, t] of ["10:00", "11:00", "14:30", "15:30", "16:30"].entries()) list.push(await book(api.as({ id: 400 + i, first_name: `К${i}` }), t));
    mono.set(list[0]!.invoice, "success"); // the dearest case: confirmed by the cron
    mono.set(list[1]!.invoice, "success");
    const spent: number[] = [];
    for (let run = 0; run < 6; run++) {
      at((15 + run) * MIN);
      const counter = { n: 0 };
      await runScheduled(api.env, clock.now(), counter);
      spent.push(counter.n);
    }
    expect(Math.max(...spent), spent.join()).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    const left = await Promise.all(list.map(async (b) => (await booking(b.id)).status));
    expect(left).toEqual(["confirmed", "confirmed", "expired", "expired", "expired"]);
  });
});

describe("refunds", () => {
  const paid = async () => {
    const b = await book();
    await pay(b.invoice);
    defaultTelegram().calls.length = 0;
    return b;
  };

  it("cancelled in time → full refund; mono confirms it by a webhook", async () => {
    const b = await paid();
    const r = await anna("POST", `/api/bookings/${b.id}/cancel`);
    expect(r.body).toMatchObject({ late: false, refundMinor: PREPAY });
    expect(texts(ANNA.id)).toEqual([expect.stringContaining("Передоплату 135 грн повернемо на картку")]);
    expect((await payment()).refundStatus).toBe("processing");
    at(MIN);
    await hook(mono.set(b.invoice, "reversed", { finalAmount: 0 }));
    expect(await payment()).toMatchObject({ status: "reversed", refundStatus: "done", refundedMinor: PREPAY });
  });

  it("PA-09: a refund is never sent twice", async () => {
    const b = await paid();
    await Promise.all([anna("POST", `/api/bookings/${b.id}/cancel`), anna("POST", `/api/bookings/${b.id}/cancel`)]);
    await admin("POST", `/api/admin/bookings/${b.id}/cancel`, { version: 3 });
    at(3 * MIN);
    await cron();
    expect(count("cancel")).toBe(1);
  });

  it("cancelled late by the client → no refund; by the salon → always", async () => {
    const b = await paid();
    const second = await book(api.as(IRA), "15:00");
    await pay(second.invoice);
    clock.now = () => kyiv(TUE, "11:00");
    expect((await anna("POST", `/api/bookings/${b.id}/cancel`)).body).toMatchObject({ late: true, refundMinor: 0 });
    expect(count("cancel")).toBe(0);
    clock.now = () => kyiv(TUE, "14:30");
    expect((await admin("POST", `/api/admin/bookings/${second.id}/cancel`, { version: 2 })).body.refundMinor).toBe(PREPAY);
    expect(count("cancel")).toBe(1);
  });

  it("«майстер не може працювати» → the cron sends the refund", async () => {
    const b = await paid();
    const r = await admin("POST", `/api/admin/masters/${encodeURIComponent(OKSANA(tid))}/unavailable/apply`, { from: TUE, to: TUE, reason: "sick", decisions: [{ bookingId: b.id, version: 2, action: "cancel" }] });
    expect(r.body.results).toEqual([{ bookingId: b.id, ok: true }]);
    expect(texts(ANNA.id)[0]).toContain("Передоплату 135 грн повернемо.");
    at(3 * MIN);
    await cron();
    expect((await payment()).refundStatus).toBe("processing");
  });

  it("no answer from mono: asks first, then sends again under the next number", async () => {
    const b = await paid();
    mono.fail.cancel = 0;
    await anna("POST", `/api/bookings/${b.id}/cancel`);
    expect((await payment()).refundStatus).toBe("requested");
    delete mono.fail.cancel;
    at(3 * MIN);
    await cron();
    const p = await payment();
    expect(p).toMatchObject({ refundStatus: "processing", refundExtRef: `rf_${p.id}_2` });
    at(5 * MIN);
    mono.set(b.invoice, "reversed", { finalAmount: 0 });
    await cron();
    expect((await payment()).refundStatus).toBe("done");
  });

  it("the answer was lost but mono did refund → not sent again", async () => {
    const b = await paid();
    mono.fail.cancel = 0;
    await anna("POST", `/api/bookings/${b.id}/cancel`);
    mono.set(b.invoice, "reversed", { finalAmount: 0 });
    at(3 * MIN);
    await cron();
    expect(count("cancel")).toBe(1);
    expect((await payment()).refundStatus).toBe("done");
  });

  it("mono refuses → the admin is asked to do it by hand", async () => {
    const b = await paid();
    mono.refundAnswer = "failure";
    await anna("POST", `/api/bookings/${b.id}/cancel`);
    expect((await payment()).refundStatus).toBe("failed");
    expect(texts(ADMIN.id)).toContainEqual(expect.stringContaining("Не вдалося автоматично повернути 135 грн для Олена"));
  });

  it("cancelled while the bank page is open: the page is closed; paid that very second → refunded", async () => {
    const b = await book();
    expect((await anna("POST", `/api/bookings/${b.id}/cancel`)).body).toMatchObject({ late: false, refundMinor: 0 });
    expect(count("remove")).toBe(1);
    await pay(b.invoice);
    expect((await booking(b.id)).status).toBe("cancelled_client");
    expect((await payment()).refundStatus).toBe("processing");
  });

  it("decision 78: leaving the payment screen is not a late cancellation", () => {
    const late = { by: "client" as const, now: 10, cancelDeadlineAt: 5, paidMinor: 0 };
    expect(cancellationOutcome(late).lateCancelDelta).toBe(1);
    expect(cancellationOutcome({ ...late, unpaid: true })).toMatchObject({ lateCancel: false, lateCancelDelta: 0 });
  });
});

describe("invoice", () => {
  it("R7: mono is unavailable → PAYMENT_FAILED, no booking is left, the same attempt works later", async () => {
    mono.fail.create = 500;
    const body = bookingBody(tid, kyiv(TUE, "12:00"));
    const r = await anna("POST", "/api/bookings", body);
    expect([r.status, r.body.error.code]).toEqual([502, "PAYMENT_FAILED"]);
    expect(await api.t.db.query.bookings.findMany()).toEqual([]);
    expect(await payments()).toEqual([]);
    delete mono.fail.create;
    expect((await anna("POST", "/api/bookings", body)).status).toBe(201);
  });

  it("E7: a repeated request gets the same booking and the same page", async () => {
    const body = bookingBody(tid, kyiv(TUE, "12:00"));
    const a = await anna("POST", "/api/bookings", body);
    const b = await anna("POST", "/api/bookings", body);
    expect(b.status).toBe(200);
    expect(b.body.payment).toEqual(a.body.payment);
    expect(mono.created).toHaveLength(1);
  });

  it("a new invoice for the same booking: the rest of the hold; not within 10 s; at most 5", async () => {
    const b = await book();
    const drop = () => api.t.sqlite.exec("update payments set status = 'expired'");
    drop();
    expect((await anna("POST", `/api/bookings/${b.id}/pay`)).status).toBe(429);
    for (let i = 1; i <= 4; i++) {
      at(i * MIN);
      expect((await anna("POST", `/api/bookings/${b.id}/pay`)).status).toBe(200);
      expect(mono.created.at(-1)?.validity).toBe(900 - i * 60);
      drop();
    }
    at(5 * MIN);
    expect((await anna("POST", `/api/bookings/${b.id}/pay`)).status).toBe(429);
    at(16 * MIN);
    expect((await anna("POST", `/api/bookings/${b.id}/pay`)).body.error.code).toBe("VALIDATION");
  });
});

describe("demo", () => {
  it("DM-06: the first entry, a paid booking and its cancellation write ≤ 80 rows", async () => {
    const demo = createTestApi({ MONO_TOKEN });
    const visitor = demo.as({ id: 901, first_name: "Гість", language_code: "uk" });
    const before = demo.t.written.total;
    await visitor("GET", "/api/me");
    const salon = (demo.t.sqlite.prepare("select id from tenants").get() as { id: string }).id;
    const r = await visitor("POST", "/api/bookings", bookingBody(salon, kyiv(TUE, "10:00"), { services: [SVC(salon, "nail-extension")] }));
    expect(r.body.payment?.pageUrl, JSON.stringify(r.body)).toContain("pay.mbnk.biz");
    const { body, headers } = mono.signed(mono.set("inv1", "success"));
    await call(demo.env, "POST", "/pay/mono/webhook", body, headers);
    expect((await visitor("POST", `/api/bookings/${r.body.booking.id}/cancel`)).body.refundMinor).toBe(39_000);
    const rows = demo.t.written.total - before;
    expect(rows).toBeLessThanOrEqual(80);
  });
});

describe("decide (07-payments §5.1)", () => {
  const p = (over: Partial<PaymentView>): PaymentView => ({ status: "created", amountMinor: 100, refundedMinor: 0, providerModifiedAt: null, ...over });
  const s = (status: ProviderState["status"], over: Partial<ProviderState> = {}): ProviderState => ({ providerInvoiceId: "i", status, amountMinor: 100, finalAmountMinor: 100, ccy: 980, modifiedAt: 10, refunds: [], ...over });

  it("only the allowed changes", () => {
    const all = ["created", "processing", "success", "failure", "expired", "reversed"] as const;
    const allowed = all.flatMap((from) => all.filter((to) => decide(p({ status: from }), s(to)).do === "move").map((to) => `${from}→${to}`));
    expect(allowed.sort()).toEqual(
      ["created→processing", "created→success", "created→failure", "created→expired", "processing→success", "processing→failure", "processing→expired", "success→reversed", "failure→success", "expired→success"].sort(),
    );
  });

  it("older → dropped; a partial refund is seen", () => {
    expect(decide(p({ providerModifiedAt: 11 }), s("success"))).toEqual({ do: "ignore", why: "stale" });
    expect(decide(p({ status: "success" }), s("success", { finalAmountMinor: 40 }))).toEqual({ do: "refunded", refundedMinor: 60 });
  });
});

describe("pages", () => {
  it("/pay/return promises nothing, leads to the bot and changes nothing", async () => {
    const b = await book();
    const r = await call(api.env, "GET", `/pay/return?b=${b.id}&l=uk`);
    expect(r.status).toBe(200);
    expect(r.body).toContain("Перевіряємо оплату");
    expect(r.body).toContain(`https://t.me/slotiva_bot?start=bk_${b.id}`);
    expect((await payment()).status).toBe("created");
    const bad = await call(api.env, "GET", `/pay/return?b=${encodeURIComponent('"><script>')}&l=en`);
    expect(bad.body).not.toContain("<script>");
    expect(bad.body).toContain("Checking your payment");
  });

  it("S-PAY-WAIT: what the screen shows", () => {
    const base = { holdLeftMs: 1, paymentStatus: "created" as const, pageUrl: "x", canPayOnsite: false, refunding: false };
    expect(payStage({ ...base, bookingStatus: "pending_payment" })).toBe("waiting");
    expect(payStage({ ...base, bookingStatus: "pending_payment", paymentStatus: "failure" })).toBe("failed");
    expect(payStage({ ...base, bookingStatus: "expired" })).toBe("expired");
    expect(payStage({ ...base, bookingStatus: "expired", refunding: true })).toBe("late");
    expect(payStage({ ...base, bookingStatus: "confirmed" })).toBe("done");
    expect(payStage({ ...base, bookingStatus: "cancelled_client" })).toBe("gone");
    expect(clockLeft(14 * 60_000 + 4_100)).toBe("14:05");
  });
});
