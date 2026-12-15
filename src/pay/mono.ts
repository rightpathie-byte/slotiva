// plata by mono (monobank acquiring), 07-payments §3. Never logs the token or a webhook body.
import { clock } from "../api/context";
import { derToRawEcdsa, fromBase64 } from "../core/crypto";
import { HOUR_MS, MINUTE_MS } from "../core/time";
import { ProviderError, type PaymentProvider, type ProviderRefund, type ProviderState } from "./provider";
import type { PaymentStatus } from "../../shared/types";

const API = "https://api.monobank.ua/api/merchant";
const UAH = 980;
const TIMEOUT_MS = 8_000;
const KEY_TTL_S = (24 * HOUR_MS) / 1000;
/** A forged signature must not make us ask mono for the key on every request. */
const KEY_REFRESH_MS = MINUTE_MS;

const STATUS: Record<string, PaymentStatus> = {
  created: "created",
  processing: "processing",
  hold: "processing", // we never ask for a hold
  success: "success",
  failure: "failure",
  reversed: "reversed",
  expired: "expired",
};

interface MonoInvoice {
  invoiceId: string;
  status: string;
  amount: number;
  ccy: number;
  finalAmount?: number;
  createdDate?: string;
  modifiedDate?: string;
  failureReason?: string;
  cancelList?: { status?: string; extRef?: string }[];
}

/** Their JSON → our state; null if it is not an invoice. */
export function monoState(json: unknown): ProviderState | null {
  const d = json as Partial<MonoInvoice> | null;
  if (!d || typeof d.invoiceId !== "string" || typeof d.status !== "string" || typeof d.amount !== "number") return null;
  const status = STATUS[d.status];
  if (!status) return null;
  const at = Date.parse(d.modifiedDate ?? d.createdDate ?? "");
  const refunds: ProviderRefund[] = (Array.isArray(d.cancelList) ? d.cancelList : []).flatMap((r) =>
    r.extRef && (r.status === "processing" || r.status === "success" || r.status === "failure") ? [{ extRef: r.extRef, status: r.status }] : [],
  );
  return {
    providerInvoiceId: d.invoiceId,
    status,
    amountMinor: d.amount,
    finalAmountMinor: typeof d.finalAmount === "number" ? d.finalAmount : d.amount,
    ccy: d.ccy ?? UAH,
    modifiedAt: Number.isFinite(at) ? at : clock.now(),
    ...(d.failureReason ? { failureReason: d.failureReason } : {}),
    refunds,
  };
}

// ---------- public key of the webhook signature ----------

let memory: { token: string; pem: string; asked: number } | null = null;
/** Tests only. */
export function forgetMonoKey(): void {
  memory = null;
}

/** Cloudflare's cache; absent in tests. */
const edgeCache = (): Cache | null => (typeof caches === "undefined" ? null : ((caches as unknown as { default?: Cache }).default ?? null));
const KEY_URL = "https://key.slotiva.internal/mono/pubkey";

async function verify(pemBase64: string, signature: Uint8Array<ArrayBuffer>, body: string): Promise<boolean> {
  const pem = new TextDecoder().decode(fromBase64(pemBase64));
  const der = fromBase64(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  const key = await crypto.subtle.importKey("spki", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, new TextEncoder().encode(body));
}

export function monoProvider(token: string): PaymentProvider {
  async function call<T>(operation: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { "X-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ProviderError(operation, 0);
    }
    const text = await res.text();
    if (!res.ok) throw new ProviderError(operation, res.status);
    try {
      return (text ? JSON.parse(text) : {}) as T;
    } catch {
      throw new ProviderError(operation, 502);
    }
  }

  async function publicKey(fresh: boolean): Promise<string> {
    const now = clock.now();
    if (!fresh) {
      if (memory?.token === token) return memory.pem;
      const hit = await edgeCache()?.match(KEY_URL);
      if (hit) {
        memory = { token, pem: await hit.text(), asked: 0 };
        return memory.pem;
      }
    }
    const { key } = await call<{ key: string }>("pubkey", "GET", "/pubkey");
    memory = { token, pem: key, asked: now };
    await edgeCache()?.put(KEY_URL, new Response(key, { headers: { "Cache-Control": `max-age=${KEY_TTL_S}` } }));
    return key;
  }

  async function signed(body: string, header: string | null): Promise<boolean> {
    if (!header) return false;
    let raw: Uint8Array<ArrayBuffer> | null;
    try {
      raw = derToRawEcdsa(fromBase64(header));
    } catch {
      raw = null; // not base64
    }
    if (!raw) return false;
    if (await verify(await publicKey(false), raw, body)) return true;
    // mono may have changed the key: read it again, once.
    if (memory && clock.now() - memory.asked < KEY_REFRESH_MS) return false;
    return verify(await publicKey(true), raw, body);
  }

  return {
    id: "mono",
    capabilities: { refund: true, partialRefund: true, cancelInvoice: true, webhook: true },

    async createInvoice(input) {
      const r = await call<{ invoiceId?: string; pageUrl?: string }>("invoice/create", "POST", "/invoice/create", {
        amount: input.amountMinor,
        ccy: UAH,
        merchantPaymInfo: { reference: input.paymentId, destination: input.description },
        redirectUrl: input.redirectUrl,
        webHookUrl: input.webhookUrl,
        validity: input.validitySec,
        paymentType: "debit",
      });
      if (!r.invoiceId || !r.pageUrl) throw new ProviderError("invoice/create", 502);
      return { providerInvoiceId: r.invoiceId, pageUrl: r.pageUrl };
    },

    async getStatus(id) {
      const state = monoState(await call("invoice/status", "GET", `/invoice/status?invoiceId=${encodeURIComponent(id)}`));
      if (!state) throw new ProviderError("invoice/status", 502);
      return state;
    },

    async refund(id, amountMinor, extRef) {
      const r = await call<{ status?: string }>("invoice/cancel", "POST", "/invoice/cancel", { invoiceId: id, amount: amountMinor, extRef });
      return { status: r.status === "success" || r.status === "failure" ? r.status : "processing" };
    },

    async cancelInvoice(id) {
      await call("invoice/remove", "POST", "/invoice/remove", { invoiceId: id });
    },

    async parseWebhook(rawBody, headers) {
      if (!(await signed(rawBody, headers.get("X-Sign")))) return { ok: false };
      const state = monoState(JSON.parse(rawBody));
      if (!state) throw new ProviderError("webhook", 400);
      return { ok: true, state };
    },
  };
}
