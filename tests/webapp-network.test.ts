// E17 in the Telegram WebView: in airplane mode fetch() may wait until the network is back instead of failing,
// so the optimistic change never rolled back and «Спробувати ще раз» never showed.
import { afterEach, describe, expect, it, vi } from "vitest";

// Mini App modules use DOM types the test tsconfig (Workers + Node) does not have: import them by a path
// variable, typed by hand.
const CLIENT = "../webapp/src/api/client";
const QUERIES = "../webapp/src/api/queries";
interface ClientModule {
  request(method: string, path: string, body?: unknown): Promise<unknown>;
  REQUEST_TIMEOUT_MS: number;
}
interface QueriesModule {
  queryClient: { getDefaultOptions(): { mutations?: { networkMode?: string }; queries?: { networkMode?: string } } };
}

async function loadClient(online: boolean, fetchImpl: typeof fetch): Promise<ClientModule> {
  vi.resetModules();
  vi.stubGlobal("window", {});
  vi.stubGlobal("navigator", { onLine: online, language: "uk" });
  vi.stubGlobal("fetch", fetchImpl);
  return (await import(/* @vite-ignore */ CLIENT)) as ClientModule;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("E17: no network", () => {
  it("offline → NETWORK at once, the request is not sent (it would land later, after the rollback)", async () => {
    const fetchSpy = vi.fn();
    const { request } = await loadClient(false, fetchSpy as unknown as typeof fetch);
    await expect(request("POST", "/bookings/x/cancel", {})).rejects.toMatchObject({ code: "NETWORK" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("a request that hangs → NETWORK after the timeout", async () => {
    vi.useFakeTimers();
    const hanging = vi.fn((_u: unknown, o?: RequestInit) => new Promise((_, rej) => o?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))));
    const { request, REQUEST_TIMEOUT_MS } = await loadClient(true, hanging as unknown as typeof fetch);
    const p = request("GET", "/me");
    const check = expect(p).rejects.toMatchObject({ code: "NETWORK" });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    await check;
  });

  it("actions and loads are not paused offline: they fail now (rollback + «Спробувати ще раз»), not later", async () => {
    await loadClient(false, vi.fn() as unknown as typeof fetch);
    const { queryClient } = (await import(/* @vite-ignore */ QUERIES)) as QueriesModule;
    expect(queryClient.getDefaultOptions().mutations?.networkMode).toBe("always");
    expect(queryClient.getDefaultOptions().queries?.networkMode).toBe("always");
  });
});


describe("E16–E18a: every failure has words for a person", () => {
  it("a code, or an answer that is not even JSON → the right text, never an English system error", async () => {
    const answer = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
    const code = (c: string) => JSON.stringify({ error: { code: c } });
    const cases: [number, string, string][] = [
      [502, "<html>Bad gateway</html>", "e.server"],
      [500, code("INTERNAL"), "e.server"],
      [429, code("RATE_LIMITED"), "e.rate"],
      [401, code("INIT_DATA_EXPIRED"), "e.session"],
    ];
    const STATE = "../webapp/src/components/QueryState";
    for (const [status, body, key] of cases) {
      const { request } = await loadClient(true, answer(status, body));
      const { errorKey } = (await import(/* @vite-ignore */ STATE)) as { errorKey(err: unknown): string };
      const err = await request("GET", "/me").catch((e: unknown) => e);
      expect(errorKey(err), `${status} ${body}`).toBe(key);
    }
  });
});
