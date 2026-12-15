// A fake plata by mono behind globalThis.fetch: invoices with states, refunds, and webhooks signed with a real key.
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { clock } from "../../src/api/context";
import { forgetMonoKey } from "../../src/pay/mono";

export const MONO_TOKEN = "test-mono-token";

export interface FakeInvoice {
  invoiceId: string;
  status: string;
  amount: number;
  ccy: number;
  finalAmount?: number;
  modifiedDate: string;
  cancelList?: { status: string; extRef: string; amount: number }[];
}

export interface FakeMono {
  invoices: Map<string, FakeInvoice>;
  /** Bodies of invoice/create. */
  created: Record<string, any>[];
  /** "create", "status", "cancel", "remove", "pubkey" in order. */
  calls: string[];
  /** These operations answer with this status (0 = the connection breaks). */
  fail: Partial<Record<string, number>>;
  /** What invoice/cancel answers. */
  refundAnswer: "processing" | "success" | "failure";
  set(id: string, status: string, over?: Partial<FakeInvoice>): FakeInvoice;
  /** The webhook request for a state: body + X-Sign. */
  signed(state: unknown, key?: KeyObject): { body: string; headers: Record<string, string> };
  /** mono changed its key. */
  rotateKey(): void;
  restore(): void;
}

const newPair = () => generateKeyPairSync("ec", { namedCurve: "P-256" });
const json = (status: number, body: unknown) => new Response(body === null ? "" : JSON.stringify(body), { status });

export function installFakeMono(): FakeMono {
  forgetMonoKey();
  const real = globalThis.fetch;
  let pair = newPair();
  let seq = 0;
  const fake: FakeMono = {
    invoices: new Map(),
    created: [],
    calls: [],
    fail: {},
    refundAnswer: "processing",
    set(id, status, over = {}) {
      const inv = { ...(fake.invoices.get(id) as FakeInvoice), status, modifiedDate: new Date(clock.now()).toISOString(), ...over };
      fake.invoices.set(id, inv);
      return inv;
    },
    signed(state, key = pair.privateKey) {
      const body = JSON.stringify(state);
      return { body, headers: { "X-Sign": sign("sha256", Buffer.from(body), key).toString("base64") } };
    },
    rotateKey: () => void (pair = newPair()),
    restore: () => void (globalThis.fetch = real),
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== "api.monobank.ua") return real(input, init);
    const op = url.pathname.split("/").pop() as string;
    fake.calls.push(op);
    if (new Headers(init?.headers).get("X-Token") !== MONO_TOKEN) return json(403, { errCode: "FORBIDDEN" });
    const code = fake.fail[op];
    if (code === 0) throw new TypeError("network");
    if (code) return json(code, { errCode: "FAILED" });
    if (op === "pubkey") return json(200, { key: Buffer.from(pair.publicKey.export({ type: "spki", format: "pem" }) as string).toString("base64") });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (op === "create") {
      fake.created.push(body);
      const invoiceId = `inv${++seq}`;
      fake.invoices.set(invoiceId, { invoiceId, status: "created", amount: body.amount, ccy: body.ccy, modifiedDate: new Date(clock.now()).toISOString() });
      return json(200, { invoiceId, pageUrl: `https://pay.mbnk.biz/${invoiceId}` });
    }
    const inv = fake.invoices.get(op === "status" ? (url.searchParams.get("invoiceId") ?? "") : body.invoiceId);
    if (!inv) return json(404, { errCode: "NOT_FOUND" });
    if (op === "status") return json(200, inv);
    if (op === "remove") {
      if (inv.status === "success") return json(400, { errCode: "INVOICE_PAID" });
      inv.status = "expired";
      return json(200, null);
    }
    if (op === "cancel") {
      inv.cancelList = [...(inv.cancelList ?? []), { status: fake.refundAnswer, extRef: body.extRef, amount: body.amount }];
      if (fake.refundAnswer === "success") Object.assign(inv, { status: "reversed", finalAmount: 0 });
      return json(200, { status: fake.refundAnswer });
    }
    return json(404, {});
  }) as typeof fetch;
  return fake;
}
