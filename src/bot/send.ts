// The ONE way the Worker sends messages to Telegram users (06-architecture §8.2).
// - 403 (bot blocked / user deactivated) → users.bot_blocked = 1, no retries (E11, JB-06).
// - 429 (flood limit) → wait retry_after and try once more if the wait is short; otherwise hand the wait back,
//   so the job queue reschedules instead of holding the Worker.
import { GrammyError, type Api } from "grammy";
import { logError } from "../core/log";
import type { Db } from "../db/client";
import { setBotBlocked } from "../db/repos/users";

type SendOptions = Parameters<Api["sendMessage"]>[2];

/** Longest 429 pause (seconds) we wait for inside one request. Waiting costs wall time, not CPU. */
export const MAX_RETRY_WAIT_S = 5;

export type SendResult =
  | { ok: true; messageId: number }
  | { ok: false; reason: "blocked" }
  | { ok: false; reason: "rate_limited"; retryAfterS: number }
  /** Telegram itself failed (5xx): the message was not delivered, the job queue may try again. */
  | { ok: false; reason: "unavailable" }
  | { ok: false; reason: "error" };

export interface SendDeps {
  api: Api;
  db: Db;
  /** Tests replace it to skip real waiting. */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Sends a text message (HTML parse mode by default). Never throws. */
export async function sendMessage(deps: SendDeps, chatId: number, text: string, options: SendOptions = {}): Promise<SendResult> {
  const opts: SendOptions = { parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...options };
  for (let attempt = 1; ; attempt++) {
    try {
      const msg = await deps.api.sendMessage(chatId, text, opts);
      return { ok: true, messageId: msg.message_id };
    } catch (e) {
      if (e instanceof GrammyError && e.error_code === 403) {
        await setBotBlocked(deps.db, chatId, true);
        return { ok: false, reason: "blocked" };
      }
      if (e instanceof GrammyError && e.error_code === 429) {
        const retryAfterS = e.parameters.retry_after ?? 1;
        if (attempt === 1 && retryAfterS <= MAX_RETRY_WAIT_S) {
          await (deps.sleep ?? realSleep)(retryAfterS * 1000);
          continue;
        }
        return { ok: false, reason: "rate_limited", retryAfterS };
      }
      logError("bot", e, { userId: chatId, kind: "sendMessage" });
      return { ok: false, reason: e instanceof GrammyError && e.error_code >= 500 ? "unavailable" : "error" };
    }
  }
}
