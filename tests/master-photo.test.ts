// A master's photo sent to the bot by the salon's admin (A-06, F-A6, decision 134).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pickSize } from "../src/bot/handlers/masterPhoto";
import { setMasterPhoto, softDeleteMaster } from "../src/db/repos/catalogEdit";
import { patchTenant } from "../src/db/repos/tenants";
import { t } from "../src/texts/i18n";
import { photoAddress } from "../webapp/src/lib/photo";
import { BOT_TOKEN, bookingBody, call, createTestApi, kyiv, makeMember, NOW, OKSANA, productionSalon, type TestApi } from "./helpers/api";
import { startFakeTelegram, type ApiCall, type FakeTelegram } from "./helpers/fakeTelegram";

let tg: FakeTelegram;
let api: TestApi;
beforeAll(async () => void (tg = await startFakeTelegram()));
afterAll(() => tg.close());
beforeEach(async () => {
  tg.calls.length = 0;
  api = createTestApi({ MODE: "production", TELEGRAM_API_ROOT: tg.apiRoot });
  await productionSalon(api);
  await makeMember(api, "prod", ADMIN, "admin");
});
afterEach(() => vi.unstubAllGlobals());

const ADMIN = { id: 601, first_name: "Ірина", language_code: "uk" };
const CLIENT = { id: 602, first_name: "Оля", language_code: "uk" };
const ID = OKSANA("prod");
const FILE = "AgACAgIAAxkBAAIB-photo_800";
const PHOTO = [
  { file_id: "AgACAgIAAxkBAAIB-photo_90", file_unique_id: "a", width: 72, height: 90 },
  { file_id: "AgACAgIAAxkBAAIB-photo_320", file_unique_id: "b", width: 256, height: 320 },
  { file_id: FILE, file_unique_id: "c", width: 640, height: 800 },
  { file_id: "AgACAgIAAxkBAAIB-photo_1280", file_unique_id: "d", width: 1024, height: 1280 },
];

let n = 0;
const base = (from: typeof ADMIN) => ({ message_id: ++n, date: 0, chat: { id: from.id, type: "private" }, from: { is_bot: false, ...from } });
async function send(body: object, on = api): Promise<ApiCall[]> {
  const from = tg.calls.length;
  expect((await call(on.env, "POST", "/bot/webhook", { update_id: ++n, ...body }, { "X-Telegram-Bot-Api-Secret-Token": "s3cret" })).status).toBe(200);
  return tg.calls.slice(from);
}
const photo = (from: typeof ADMIN, on = api) => send({ message: { ...base(from), photo: PHOTO } }, on);
const tap = (from: typeof ADMIN, data: string, replied = true) =>
  send({ callback_query: { id: `c${++n}`, chat_instance: "x", from: { is_bot: false, ...from }, data, message: { ...base(from), text: "…", ...(replied ? { reply_to_message: { ...base(from), photo: PHOTO } } : {}) } } });
const edited = (calls: ApiCall[]) => calls.find((c) => c.method === "editMessageText")?.body.text;
const stored = () => (api.t.sqlite.prepare("select photo from masters where id = ?").get(ID) as { photo: string | null }).photo;

describe("MP-01: the admin sends a photo and taps whose it is", () => {
  it("the question answers the photo and lists the masters; the tap saves it, clients see it; it can be removed", async () => {
    const ask = (await photo(ADMIN)).find((c) => c.method === "sendMessage")!;
    expect(ask.body.text).toBe(t("uk", "msg.master-photo.text"));
    expect(ask.body.reply_parameters).toHaveProperty("message_id");
    const rows = (ask.body.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard.flat();
    expect(rows).toContainEqual(expect.objectContaining({ callback_data: `mp:${ID}` }));
    expect(rows.at(-1)?.callback_data).toBe("mpc");
    for (const r of rows) expect(Buffer.byteLength(r.callback_data)).toBeLessThanOrEqual(64);

    expect(edited(await tap(ADMIN, `mp:${ID}`))).toContain("Фото збережено");
    const salon = (await api.as(CLIENT)("GET", "/api/salon")).body.salon;
    expect(salon.masters.find((m: { id: string }) => m.id === ID).photo).toBe(`tg:${FILE}`);

    expect(edited(await tap(ADMIN, `mpx:${ID}`))).toContain("Фото прибрано");
    expect(stored()).toBeNull();
  });

  it("the photo is gone from the chat, or the master is: says so and changes nothing", async () => {
    const before = stored();
    expect(edited(await tap(ADMIN, `mp:${ID}`, false))).toBe(t("uk", "msg.master-photo.failed"));
    expect(edited(await tap(ADMIN, "mp:nobody"))).toBe(t("uk", "msg.master-photo.failed"));
    expect(stored()).toBe(before);
    expect(edited(await tap(ADMIN, "mpc"))).toBe(t("uk", "msg.master-photo.cancelled"));
  });

  it("the smallest sharp copy is taken", () => {
    expect(pickSize(PHOTO)?.file_id).toBe(FILE);
    expect(pickSize(PHOTO.slice(0, 2))?.width).toBe(256);
    expect(pickSize([])).toBeUndefined();
  });
});

describe("MP-04: the salon's own cover", () => {
  const COVER = "AgACAgIAAxkBAAIB-photo_1280";
  const cover = async () => (await api.as(CLIENT)("GET", "/api/salon")).body.salon.cover;

  it("the stock photo until the admin sends one; then the app and the confirmation show it; it can be removed", async () => {
    expect(await cover()).toBe("/media/salon/cover.webp");
    const ask = (await photo(ADMIN)).find((c) => c.method === "sendMessage")!;
    expect(JSON.stringify(ask.body.reply_markup)).toContain('"callback_data":"cv"');

    expect(edited(await tap(ADMIN, "cv"))).toBe(t("uk", "msg.master-photo.cover-ok"));
    expect(await cover()).toBe(`/media/tg/${COVER}`);
    const from = tg.calls.length;
    const r = await api.as(CLIENT)("POST", "/api/bookings", bookingBody("prod", kyiv("2026-12-15", "10:00"), { master: ID }));
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    expect(tg.calls.slice(from).find((c) => c.method === "sendPhoto" && c.body.chat_id === CLIENT.id)?.body.photo).toBe(COVER);

    expect(edited(await tap(ADMIN, "cvx"))).toBe(t("uk", "msg.master-photo.cover-removed"));
    expect(await cover()).toBe("/media/salon/cover.webp");
  });

  it("the photo is gone from the chat → says so; a client's forged tap changes nothing", async () => {
    expect(edited(await tap(ADMIN, "cv", false))).toBe(t("uk", "msg.master-photo.failed"));
    await tap(CLIENT, "cv");
    expect(await cover()).toBe("/media/salon/cover.webp");
  });

  it("its address works only while it is the cover", async () => {
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("/getFile") ? Response.json({ ok: true, result: { file_path: "photos/c.jpg" } }) : new Response("JPEG")));
    expect((await call(api.env, "GET", `/media/tg/${COVER}`)).status).toBe(404);
    await patchTenant(api.t.db, "prod", { cover: `tg:${COVER}` });
    expect((await call(api.env, "GET", `/media/tg/${COVER}`)).status).toBe(200);
  });
});

describe("MP-02: nobody else can change photos", () => {
  it("a client's photo gets the usual answer, and a forged tap changes nothing", async () => {
    const before = stored();
    expect((await photo(CLIENT)).find((c) => c.method === "sendMessage")?.body.text).toBe(t("uk", "msg.e19.text"));
    await tap(CLIENT, `mp:${ID}`);
    await tap(CLIENT, `mpx:${ID}`);
    expect(stored()).toBe(before);
  });

  it("the demo keeps its ready-made photos", async () => {
    const demo = createTestApi({ TELEGRAM_API_ROOT: tg.apiRoot });
    expect((await photo(ADMIN, demo)).find((c) => c.method === "sendMessage")?.body.text).toBe(t("uk", "msg.e19.text"));
  });
});

describe("MP-03: GET /media/tg/:fileId", () => {
  const get = (file = FILE, on = api) => call(on.env, "GET", `/media/tg/${file}`);
  /** Telegram with the photo; `over` breaks it. Records every address asked. */
  function telegram(over: (url: string) => Response | undefined = () => undefined): string[] {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      asked.push(String(input));
      return over(String(input)) ?? (String(input).includes("/getFile") ? Response.json({ ok: true, result: { file_path: "photos/file_1.jpg" } }) : new Response("JPEG", { headers: { "Content-Type": "application/octet-stream" } }));
    });
    return asked;
  }

  it("gives a master's photo as JPEG for 30 days, without the address that holds the token", async () => {
    await setMasterPhoto(api.t.db, "prod", ID, `tg:${FILE}`);
    const asked = telegram();
    const r = await get();
    expect(r).toMatchObject({ status: 200, body: "JPEG" });
    expect(r.headers.get("Content-Type")).toBe("image/jpeg");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=2592000, immutable");
    expect(asked[1]).toContain("/photos/file_1.jpg");
    expect(JSON.stringify([...r.headers])).not.toContain(BOT_TOKEN);
  });

  it("any other file, a deleted master's photo and the demo → 404, Telegram is not asked", async () => {
    const asked = telegram();
    expect((await get()).status).toBe(404);
    expect((await get("a..b%2Fc")).status).toBe(404);
    await setMasterPhoto(api.t.db, "prod", ID, `tg:${FILE}`);
    await softDeleteMaster(api.t.db, "prod", ID, NOW);
    expect((await get()).status).toBe(404);
    expect((await get(FILE, createTestApi())).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("Telegram is down → 502 that is not cached; the token is not logged", async () => {
    await setMasterPhoto(api.t.db, "prod", ID, `tg:${FILE}`);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    telegram((url) => {
      throw new Error(`failed ${url}`);
    });
    const r = await get();
    expect(r.status).toBe(502);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(BOT_TOKEN);
    log.mockRestore();
  });

  it("the Mini App asks for it by this address; other values mean initials", () => {
    expect(photoAddress(`tg:${FILE}`)).toBe(`/media/tg/${FILE}`);
    expect(photoAddress("/media/salon/oksana.webp")).toBe("/media/salon/oksana.webp");
    expect(photoAddress(null)).toBeNull();
    expect(photoAddress("https://evil.example/x.jpg")).toBeNull();
  });
});
