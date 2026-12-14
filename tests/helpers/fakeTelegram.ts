// A fake Telegram Bot API server for tests: point TELEGRAM_API_ROOT at it, read the recorded calls.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface ApiCall {
  method: string;
  body: Record<string, unknown>;
}

export interface FakeFailure {
  code: number;
  description: string;
  retryAfter?: number;
  times?: number;
}

export interface FakeTelegram {
  apiRoot: string;
  calls: ApiCall[];
  /** When set, every call except getMe answers with this Bot API error (code 400). */
  failWith: string | null;
  /** A specific error for the next `times` calls (default: until cleared), e.g. 403 or 429 with retry_after. */
  fail: FakeFailure | null;
  close(): Promise<void>;
}

const BOT_INFO = {
  id: 1000,
  is_bot: true,
  first_name: "Slotiva",
  username: "slotiva_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
};

export async function startFakeTelegram(): Promise<FakeTelegram> {
  const calls: ApiCall[] = [];
  const state = { failWith: null as string | null, fail: null as FakeFailure | null };
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c: Buffer) => (raw += c.toString()));
    req.on("end", () => {
      const method = (req.url ?? "").split("/").pop() ?? "";
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      calls.push({ method, body });
      res.setHeader("Content-Type", "application/json");
      const f = state.fail;
      if (f && method !== "getMe") {
        if (f.times !== undefined && --f.times <= 0) state.fail = null;
        const parameters = f.retryAfter !== undefined ? { retry_after: f.retryAfter } : undefined;
        res.end(JSON.stringify({ ok: false, error_code: f.code, description: f.description, parameters }));
        return;
      }
      if (state.failWith && method !== "getMe") {
        res.end(JSON.stringify({ ok: false, error_code: 400, description: state.failWith }));
        return;
      }
      const result = method === "getMe" ? BOT_INFO : { message_id: calls.length, date: 0, chat: { id: 1, type: "private" } };
      res.end(JSON.stringify({ ok: true, result }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    apiRoot: `http://127.0.0.1:${port}`,
    calls,
    get failWith() {
      return state.failWith;
    },
    set failWith(v) {
      state.failWith = v;
    },
    get fail() {
      return state.fail;
    },
    set fail(v) {
      state.fail = v ? { ...v } : null;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
