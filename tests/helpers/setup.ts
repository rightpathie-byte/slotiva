// Runs before every test file: a fake Telegram server, so that notifications sent by API routes never reach
// api.telegram.org. createTestApi uses it unless a test passes its own TELEGRAM_API_ROOT.
import { afterAll, beforeAll } from "vitest";
import { startFakeTelegram, type FakeTelegram } from "./fakeTelegram";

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
