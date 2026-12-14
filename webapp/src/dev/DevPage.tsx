// TEMPORARY developer screen (stage 3): lets the author call the client API from inside Telegram and see the raw
// JSON. Labels are developer-facing English, not product texts. Removed in stage 5 when the real screens arrive.
import { useState } from "react";
import type { BookingDto, SalonDto, SlotDto } from "../../../shared/types";
import { api, type ApiReply } from "../lib/api";
import { tg } from "../lib/telegram";

type Log = { title: string; reply: ApiReply };

function key(): string {
  return crypto.randomUUID();
}

export function DevPage({ onClose }: { onClose: () => void }) {
  const [log, setLog] = useState<Log | null>(null);
  const [busy, setBusy] = useState(false);
  const [salon, setSalon] = useState<SalonDto | null>(null);
  const [last, setLast] = useState<BookingDto | null>(null);

  async function run(title: string, fn: () => Promise<ApiReply>) {
    setBusy(true);
    try {
      setLog({ title, reply: await fn() });
    } catch (e) {
      setLog({ title, reply: { status: 0, ok: false, body: { error: { code: "INTERNAL", details: { network: String(e) } } } } });
    } finally {
      setBusy(false);
    }
  }

  /** First master of the salon and their first service — the test subject for slots and bookings. */
  async function subject(): Promise<{ service: string; master: string }> {
    let s = salon;
    if (!s) {
      const r = await api<{ salon: SalonDto }>("GET", "/api/salon");
      s = (r.body as { salon: SalonDto }).salon;
      setSalon(s);
    }
    const master = s.masters[0];
    return { service: master?.serviceIds[0] ?? "", master: master?.id ?? "any" };
  }

  async function nearest(): Promise<ApiReply<{ slots: SlotDto[] }>> {
    const { service, master } = await subject();
    return api("GET", `/api/slots/nearest?services=${encodeURIComponent(service)}&master=${encodeURIComponent(master)}`);
  }

  async function book(startAt?: number): Promise<ApiReply> {
    const { service, master } = await subject();
    let at = startAt;
    if (at === undefined) {
      const n = await nearest();
      at = (n.body as { slots: SlotDto[] }).slots?.[0]?.startAt;
      if (at === undefined) return n;
    }
    const r = await api<{ booking: BookingDto }>("POST", "/api/bookings", { services: [service], master, startAt: at, name: "Test", idempotencyKey: key() });
    if (r.ok) setLast((r.body as { booking: BookingDto }).booking);
    return r;
  }

  const actions: [string, () => Promise<ApiReply>][] = [
    ["GET /api/me", () => api("GET", "/api/me")],
    ["GET /api/salon", () => api("GET", "/api/salon")],
    ["Nearest slots", nearest],
    [
      "Availability 14 days",
      async () => {
        const { service, master } = await subject();
        const today = new Date().toISOString().slice(0, 10);
        return api("GET", `/api/availability?services=${encodeURIComponent(service)}&master=${encodeURIComponent(master)}&from=${today}&days=14`);
      },
    ],
    ["Book nearest slot", () => book()],
    [
      "Double booking test",
      async () => {
        const n = await nearest();
        const at = (n.body as { slots: SlotDto[] }).slots?.[0]?.startAt;
        if (at === undefined) return n;
        const [a, b] = await Promise.all([book(at), book(at)]);
        return { status: 207, ok: true, body: { first: a, second: b } };
      },
    ],
    ["My upcoming", () => api("GET", "/api/bookings/my?tab=upcoming")],
    ["My past", () => api("GET", "/api/bookings/my?tab=past")],
    [
      "Reschedule last → next slot",
      async () => {
        if (!last) return { status: 0, ok: false, body: null };
        const n = await nearest();
        const next = (n.body as { slots: SlotDto[] }).slots?.find((s) => s.startAt !== last.startAt);
        if (!next) return n;
        const r = await api<{ booking: BookingDto }>("POST", `/api/bookings/${last.id}/reschedule`, { startAt: next.startAt });
        if (r.ok) setLast((r.body as { booking: BookingDto }).booking);
        return r;
      },
    ],
    ["Cancel last", async () => (last ? api("POST", `/api/bookings/${last.id}/cancel`) : { status: 0, ok: false, body: null })],
    [
      "Open .ics of last",
      async () => {
        if (last?.icsUrl) tg?.openLink(last.icsUrl);
        return { status: last?.icsUrl ? 200 : 0, ok: Boolean(last?.icsUrl), body: { icsUrl: last?.icsUrl ?? null } };
      },
    ],
    [
      "Share my contact",
      async () => {
        if (!tg?.requestContact || !tg.isVersionAtLeast("6.9")) return { status: 0, ok: false, body: { error: "requestContact unavailable" } };
        const shared = await new Promise<boolean>((resolve) => tg?.requestContact?.(resolve));
        if (!shared) return { status: 0, ok: false, body: { shared } };
        // The contact goes to the bot, not to us: wait until the bot has saved it (up to 5 tries, 06-architecture §7.2).
        let me: ApiReply = { status: 0, ok: false, body: null };
        for (let i = 0; i < 5; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          me = await api("GET", "/api/me");
          if ((me.body as { me?: { hasPhone?: boolean } })?.me?.hasPhone) break;
        }
        return me;
      },
    ],
    ["Unknown route (404)", () => api("GET", "/api/nope")],
  ];

  return (
    <main className="px-4 py-5 font-sans text-text">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-[20px] font-bold">API test</h1>
        <button className="rounded-xl border border-border px-3 py-1.5 text-[14px]" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="mb-3 text-[13px] text-text-muted">Last booking: {last ? `${new Date(last.startAt).toLocaleString()} · ${last.status}` : "—"}</p>
      <div className="grid grid-cols-2 gap-2">
        {actions.map(([title, fn]) => (
          <button
            key={title}
            disabled={busy}
            className="rounded-xl bg-surface px-3 py-2.5 text-left text-[14px] shadow-card disabled:opacity-50"
            onClick={() => void run(title, fn)}
          >
            {title}
          </button>
        ))}
      </div>
      {log && (
        <section className="mt-4 rounded-xl border border-border bg-surface p-3">
          <div className="mb-2 text-[14px] font-bold">
            {log.title} → <span className={log.reply.ok ? "text-text" : "text-accent"}>{log.reply.status}</span>
          </div>
          <pre className="max-h-[55vh] overflow-auto text-[11px] leading-4 whitespace-pre-wrap break-all">{JSON.stringify(log.reply.body, null, 2)}</pre>
        </section>
      )}
    </main>
  );
}
