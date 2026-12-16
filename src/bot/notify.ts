// Messages that go out right after a booking event (04-flows F-C2, F-C5, F-A2, F-A9, §4):
// the client (MSG-BOOKED, MSG-RESCHEDULED, MSG-CANCELLED, …), the salon's admins (MSG-ADM-*) and the booking's
// master (MSG-M-*). Demo: the visitor is client, admin and master at once, so admin/master messages come to them
// with a marker line. Whoever acted as admin/master does not get a message about their own action.
// Never throws: a failed notification must not fail the booking.
import { Api, InlineKeyboard } from "grammy";
import { formatPrice, localAddress } from "../core/format";
import { logError } from "../core/log";
import type { DataSource } from "../data/source";
import { masterNameOf } from "../data/types";
import type { Db } from "../db/client";
import { bookingItemsFor } from "../db/repos/bookings";
import { getClient } from "../db/repos/clients";
import { staffOf } from "../db/repos/tenants";
import { getUser } from "../db/repos/users";
import type { Booking, BookingItem, Client, Tenant } from "../db/schema";
import { webAppUrl, type Env } from "../env";
import { clock } from "../api/context";
import { icsUrl } from "../api/dto";
import { getPreset } from "../presets";
import { escapeHtml, t, type Lang } from "../texts/i18n";
import { card, visitLines, whenText, withMarker } from "./card";
import { directionsUrl, masterChangedKeyboard, masterOpenKeyboard } from "./keyboards";
import { sendMessage, sendPhoto, type SendDeps } from "./send";

export interface Moment {
  masterId: string;
  startAt: number;
  endAt: number;
}

export type NotifyEvent =
  /** confirmed → client + admins + master; pending_approval → admins (with Approve / Decline); pending_payment → nobody yet. */
  | { kind: "created"; booking: Booking }
  | { kind: "approved"; booking: Booking }
  | { kind: "declined"; booking: Booking; refundMinor: number }
  | { kind: "rescheduled"; booking: Booking; before: Moment }
  /** By the client (cancelled_client) or the salon (cancelled_salon), from the booking's status. */
  | { kind: "cancelled"; booking: Booking; refundMinor: number }
  /** «Майстер не може працювати» (F-A8): the visit goes to another master at the same time … */
  | { kind: "masterChanged"; booking: Booking; oldMasterId: string }
  /** … or is cancelled with an apology. */
  | { kind: "masterAway"; booking: Booking; refundMinor: number }
  // Online payment (F-C3, E4, E5). `amountMinor` = the sum of the invoice (payMismatch: what really came).
  | { kind: "paid"; booking: Booking; amountMinor: number }
  | { kind: "payFailed"; booking: Booking; pageUrl: string | null; canPayOnsite?: boolean }
  | { kind: "payExpired"; booking: Booking }
  /** Paid, but there is nothing to pay for any more: the time is taken or the booking cancelled. Refunded. */
  | { kind: "paidTooLate"; booking: Booking; amountMinor: number }
  | { kind: "refundFailed"; booking: Booking; amountMinor: number }
  | { kind: "payMismatch"; booking: Booking; amountMinor: number }
  /** Ratings 1–3 only (F-A9 MSG-ADM-REVIEW-LOW). */
  | { kind: "reviewLow"; booking: Booking; rating: number; comment: string | null };

export interface Actor {
  tgId: number;
  as: "client" | "admin" | "master";
}

export interface NotifyDeps {
  env: Env;
  db: Db;
  tenant: Tenant;
  source: DataSource;
  /** Tests replace it to skip real 429 waits. */
  sleep?: SendDeps["sleep"];
}

/** Bot API client without a Bot (no getMe): API routes send messages with it. */
export function botApi(env: Pick<Env, "BOT_TOKEN" | "TELEGRAM_API_ROOT">): Api {
  return new Api(env.BOT_TOKEN, env.TELEGRAM_API_ROOT ? { apiRoot: env.TELEGRAM_API_ROOT } : undefined);
}

type Audience = { to: "client" } | { to: "admins" } | { to: "master"; masterId: string };

interface Outgoing {
  audience: Audience;
  /** Address of the picture above the text. */
  photo?: string;
  build(lang: Lang): Promise<{ text: string; kb?: InlineKeyboard }> | { text: string; kb?: InlineKeyboard };
}

interface View {
  booking: Booking;
  items: BookingItem[];
  client: Client | null;
  masterName: (id: string) => string;
}

export async function notify(deps: NotifyDeps, event: NotifyEvent, actor: Actor): Promise<void> {
  try {
    await deliver(deps, event, actor);
  } catch (e) {
    logError("bot", e, { kind: `notify:${event.kind}` });
  }
}

async function deliver(deps: NotifyDeps, event: NotifyEvent, actor: Actor): Promise<void> {
  const { db, tenant, env } = deps;
  const b = event.booking;
  const [itemsMap, client, staff, catalog] = await Promise.all([
    bookingItemsFor(db, tenant.id, [b.id]),
    getClient(db, tenant.id, b.clientId),
    staffOf(db, tenant.id),
    deps.source.catalog(tenant),
  ]);
  const view: View = {
    booking: b,
    items: itemsMap.get(b.id) ?? [],
    client,
    masterName: (id) => masterNameOf(catalog, id),
  };
  const messages = compose(deps, event, view);
  if (messages.length === 0) return;

  const clientUser = client?.tgId != null && messages.some((m) => m.audience.to === "client") ? await getUser(db, client.tgId) : null;
  const send: SendDeps = { api: botApi(env), db, sleep: deps.sleep };
  const demo = tenant.mode === "demo";
  const notActor = (tgId: number) => actor.as === "client" || tgId !== actor.tgId;

  for (const m of messages) {
    const a = m.audience;
    const recipients: { tgId: number; lang: Lang; marker: "msg.adm.demo" | "msg.m.demo" | null }[] =
      a.to === "client"
        ? clientUser && !clientUser.botBlocked
          ? [{ tgId: clientUser.tgId, lang: clientUser.lang, marker: null }]
          : []
        : staff
            .filter((s) => !s.botBlocked && notActor(s.tgId) && (a.to === "admins" ? s.role === "admin" : s.role === "master" && s.masterId === a.masterId))
            .map((s) => ({ tgId: s.tgId, lang: s.lang, marker: demo ? (a.to === "admins" ? "msg.adm.demo" : "msg.m.demo") : null }));
    for (const r of recipients) {
      const { text, kb } = await m.build(r.lang);
      const full = withMarker(text, r.marker && t(r.lang, r.marker));
      const options = kb ? { reply_markup: kb } : {};
      await (m.photo ? sendPhoto(send, r.tgId, m.photo, full, options) : sendMessage(send, r.tgId, full, options));
    }
  }
}

// ---------- texts ----------

function servicesOf(v: View, lang: Lang): string {
  return v.items.map((i) => (lang === "en" ? i.nameEn : i.nameUk)).join(", ");
}

function clientName(v: View): string {
  return v.client?.name ?? "";
}

/** The salon's cover as JPEG: photos by address must be JPEG to be safe. `npm run media` makes both. */
function coverUrl(env: Env, tenant: Tenant): string | undefined {
  const cover = getPreset(tenant.preset).cover;
  return cover ? `${env.PUBLIC_URL.replace(/\/+$/, "")}${cover.replace(/\.webp$/, ".jpg")}` : undefined;
}

export function paymentLine(b: Pick<Booking, "totalMinor" | "prepayMinor">, lang: Lang): string {
  if (b.prepayMinor <= 0) return t(lang, "msg.booked.pay-onsite", { price: formatPrice(b.totalMinor, lang) });
  if (b.prepayMinor >= b.totalMinor) return t(lang, "msg.booked.pay-full");
  return t(lang, "msg.booked.pay-deposit", { prepay: formatPrice(b.prepayMinor, lang), rest: formatPrice(b.totalMinor - b.prepayMinor, lang) });
}

function compose(deps: NotifyDeps, event: NotifyEvent, v: View): Outgoing[] {
  const { env, tenant } = deps;
  const tz = tenant.timezone;
  const b = v.booking;
  const client = { client: clientName(v) };
  const adminOpen = (lang: Lang) => new InlineKeyboard().webApp(t(lang, "msg.adm.open"), webAppUrl(env, `/admin/booking/${b.id}`));
  const masterOpen = (lang: Lang) => masterOpenKeyboard(env, lang);
  const rebook = (lang: Lang, key: "msg.cancelled.again" | "msg.other-time") => new InlineKeyboard().webApp(t(lang, key), webAppUrl(env, `/go/rebook_${b.id}`));
  /** The quote about this booking; `address` only where the client is still coming. */
  const visit = (lang: Lang, o: { masterId?: string | null; address?: boolean; startAt?: number; endAt?: number } = {}) => {
    const masterId = o.masterId === undefined ? b.masterId : o.masterId;
    return visitLines(
      {
        startAt: o.startAt ?? b.startAt,
        endAt: o.endAt ?? b.endAt,
        services: servicesOf(v, lang),
        master: masterId ? v.masterName(masterId) : undefined,
        address: o.address ? localAddress(tenant, lang) : null,
      },
      tz,
      lang,
    );
  };
  const refundLine = (lang: Lang, minor: number) => minor > 0 && t(lang, "msg.salon-cancel.refund", { prepay: formatPrice(minor, lang) });

  const booked: Outgoing = {
    audience: { to: "client" },
    photo: coverUrl(env, tenant),
    async build(lang) {
      const kb = new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(env, "/my"));
      const maps = directionsUrl(tenant);
      if (maps) kb.url(t(lang, "msg.booked.directions"), maps);
      const ics = await icsUrl(env, b.id);
      if (ics) kb.row().url(t(lang, "msg.booked.calendar"), `${ics}&l=${lang}`);
      return { text: card(t(lang, "msg.booked.title", { salon_short: tenant.name }), visit(lang, { address: true }), [paymentLine(b, lang)]), kb };
    },
  };

  const admNew = (pending: boolean): Outgoing => ({
    audience: { to: "admins" },
    build(lang) {
      const phone = v.client?.phone;
      const text = card(t(lang, pending ? "msg.adm.pending" : "msg.adm.new", client), [...visit(lang), phone && escapeHtml(phone)], [paymentLine(b, lang)]);
      const kb = adminOpen(lang);
      if (pending) kb.row().text(t(lang, "msg.adm.approve"), `adm:approve:${b.id}`).text(t(lang, "msg.adm.decline"), `adm:decline:${b.id}`);
      return { text, kb };
    },
  });

  const admMoney = (key: "msg.adm.paid" | "msg.adm.refund" | "msg.adm.refund-fail" | "msg.adm.pay-mismatch", minor: number): Outgoing => ({
    audience: { to: "admins" },
    build: (lang) => ({
      text: card(
        t(lang, key, { amount: formatPrice(minor, lang) }),
        [`<b>${escapeHtml(clientName(v))}</b>`, whenText({ startAt: b.startAt }, tz, lang), escapeHtml(servicesOf(v, lang))],
        [key === "msg.adm.refund-fail" && t(lang, "msg.adm.refund-fail.text"), key === "msg.adm.pay-mismatch" && t(lang, "msg.adm.pay-mismatch.text")],
      ),
      kb: adminOpen(lang),
    }),
  });

  const masterNew = (masterId: string): Outgoing => ({
    audience: { to: "master", masterId },
    build: (lang) => ({ text: card(t(lang, "msg.m.new", client), visit(lang, { masterId: null })), kb: masterOpen(lang) }),
  });

  const masterCancel = (masterId: string, at: { startAt: number; endAt: number } = b): Outgoing => ({
    audience: { to: "master", masterId },
    build: (lang) => ({ text: card(t(lang, "msg.m.cancel", client), visit(lang, { masterId: null, startAt: at.startAt, endAt: at.endAt })), kb: masterOpen(lang) }),
  });

  switch (event.kind) {
    case "created":
      if (b.status === "confirmed") return [booked, admNew(false), masterNew(b.masterId)];
      if (b.status === "pending_approval") return [admNew(true)];
      return [];

    case "approved":
      return [booked, masterNew(b.masterId)];

    case "declined":
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.declined.title"), visit(lang), [refundLine(lang, event.refundMinor), t(lang, "msg.declined.text")]),
            kb: rebook(lang, "msg.other-time"),
          }),
        },
      ];

    case "rescheduled": {
      const before = event.before;
      const was = (lang: Lang) => `<s>${t(lang, "msg.card.moved", { when: whenText(before, tz, lang) })}</s>`;
      const out: Outgoing[] = [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.rescheduled.title"), visit(lang, { address: true })),
            kb: new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(env, "/my")),
          }),
        },
        { audience: { to: "admins" }, build: (lang) => ({ text: card(t(lang, "msg.adm.resch", client), [was(lang), ...visit(lang)]), kb: adminOpen(lang) }) },
      ];
      if (before.masterId === b.masterId) {
        out.push({ audience: { to: "master", masterId: b.masterId }, build: (lang) => ({ text: card(t(lang, "msg.m.resch", client), [was(lang), ...visit(lang, { masterId: null })]), kb: masterOpen(lang) }) });
      } else {
        out.push(masterCancel(before.masterId, before), masterNew(b.masterId));
      }
      return out;
    }

    case "cancelled": {
      const bySalon = b.status === "cancelled_salon";
      const refund = event.refundMinor;
      const toClient: Outgoing = {
        audience: { to: "client" },
        build(lang) {
          if (bySalon) return { text: card(t(lang, "msg.salon-cancel.title"), visit(lang), [refundLine(lang, refund), t(lang, "msg.salon-cancel.again")]), kb: rebook(lang, "msg.other-time") };
          const footer = refund > 0 ? t(lang, "msg.cancelled.refund", { prepay: formatPrice(refund, lang) }) : t(lang, "msg.cancelled.text");
          return { text: card(t(lang, "msg.cancelled.title"), visit(lang), [footer]), kb: rebook(lang, "msg.cancelled.again") };
        },
      };
      const toAdmins: Outgoing = {
        audience: { to: "admins" },
        build: (lang) => ({
          text: card(t(lang, "msg.adm.cancel", client), visit(lang), [
            b.lateCancel && t(lang, "msg.adm.cancel.late"),
            refund > 0 && t(lang, "msg.adm.cancel.refund", { prepay: formatPrice(refund, lang) }),
          ]),
          kb: adminOpen(lang),
        }),
      };
      return [toClient, toAdmins, masterCancel(b.masterId)];
    }

    case "masterChanged":
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.master-changed.title", { new_master: v.masterName(b.masterId) }), visit(lang, { address: true }), [
              t(lang, "msg.master-changed.text", { old_master: v.masterName(event.oldMasterId) }),
            ]),
            kb: masterChangedKeyboard(env, lang, b.id),
          }),
        },
        masterCancel(event.oldMasterId),
        masterNew(b.masterId),
      ];

    case "masterAway":
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.master-sick.title", { master: v.masterName(b.masterId) }), visit(lang, { masterId: null }), [
              refundLine(lang, event.refundMinor),
              t(lang, "msg.master-sick.again"),
            ]),
            kb: rebook(lang, "msg.other-time"),
          }),
        },
        masterCancel(b.masterId),
      ];

    case "paid": {
      const paid = admMoney("msg.adm.paid", event.amountMinor);
      // With manual approval the client is told once the salon approves.
      if (b.status === "pending_approval") return [paid, admNew(true)];
      return b.status === "confirmed" ? [booked, paid, masterNew(b.masterId)] : [paid];
    }

    case "payFailed":
      return [
        {
          audience: { to: "client" },
          build(lang) {
            const kb = new InlineKeyboard();
            if (event.pageUrl) kb.url(t(lang, "msg.pay-fail.retry"), event.pageUrl);
            if (event.canPayOnsite) kb.row().text(t(lang, "msg.pay-fail.onsite"), `pay:onsite:${b.id}`);
            const mm = Math.max(1, Math.ceil(((b.holdUntil ?? 0) - clock.now()) / 60_000));
            return { text: card(t(lang, "msg.pay-fail.title"), visit(lang), [t(lang, "msg.pay-fail.text", { mm })]), kb };
          },
        },
      ];

    case "payExpired":
      return [{ audience: { to: "client" }, build: (lang) => ({ text: card(t(lang, "msg.pay-expired.title"), visit(lang), [t(lang, "msg.pay-expired.text")]), kb: rebook(lang, "msg.cancelled.again") }) }];

    case "paidTooLate": {
      const refund = admMoney("msg.adm.refund", event.amountMinor);
      // Paid twice: the booking itself is fine, only the second payment goes back.
      if (b.status === "confirmed" || b.status === "pending_approval") return [refund];
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text:
              b.status === "expired"
                ? card(t(lang, "msg.pay-late.title"), visit(lang), [t(lang, "msg.pay-late.text")])
                : card(t(lang, "msg.cancelled.title"), visit(lang), [t(lang, "msg.cancelled.refund", { prepay: formatPrice(event.amountMinor, lang) })]),
            kb: rebook(lang, "msg.other-time"),
          }),
        },
        refund,
      ];
    }

    case "refundFailed":
      return [admMoney("msg.adm.refund-fail", event.amountMinor)];

    case "payMismatch":
      return [admMoney("msg.adm.pay-mismatch", event.amountMinor)];

    case "reviewLow":
      if (event.rating > 3) return [];
      return [
        {
          audience: { to: "admins" },
          build: (lang) => ({
            text: card(t(lang, "msg.adm.review-low", { stars: event.rating, ...client }), [
              t(lang, "msg.card.master", { master: v.masterName(b.masterId) }),
              event.comment && t(lang, "msg.card.comment", { comment: event.comment }),
            ]),
            kb: adminOpen(lang),
          }),
        },
      ];
  }
}
