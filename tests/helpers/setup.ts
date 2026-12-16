// Runs before every test file: a fake Telegram server, so that notifications sent by API routes never reach
// api.telegram.org. createTestApi uses it unless a test passes its own TELEGRAM_API_ROOT.
import { afterAll, beforeAll } from "vitest";
import { startFakeTelegram, type ApiCall, type FakeTelegram } from "./fakeTelegram";

let tg: FakeTelegram | null = null;

beforeAll(async () => {
  tg = await startFakeTelegram();
  process.env.SLOTIVA_TEST_TG_ROOT = tg.apiRoot;
});

afterAll(async () => {
  await tg?.close();
});

/** The shared fake Telegram of this test file (its `calls` show the notifications). */
export function defaultTelegram(): FakeTelegram {
  if (!tg) throw new Error("fake Telegram is not started yet");
  return tg;
}

/** A message in the chat: text, or a photo with the text under it. */
export const isMessage = (c: ApiCall): boolean => c.method === "sendMessage" || c.method === "sendPhoto";

/** Its text as Telegram shows it: no tags, ordinary spaces. */
export const shown = (c: ApiCall): string => String(c.body.text ?? c.body.caption).replace(/<\/?(?:b|i|s|blockquote)>/g, "").replace(/\u00a0/g, " ");
