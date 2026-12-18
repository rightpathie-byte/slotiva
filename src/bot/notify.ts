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
import { localDate } from "../core/time";
import { bookingItemsFor, visitBookings } from "../db/repos/bookings";
import { getClient } from "../db/repos/clients";
import { staffOf } from "../db/repos/tenants";
import { getUser } from "../db/repos/users";
import type { Booking, BookingItem, Client, Tenant } from "../db/schema";
import { webAppUrl, type Env } from "../env";
import { clock } from "../api/context";
import { icsUrl } from "../api/dto";
import { getPreset } from "../presets";
import { escapeHtml, t, type Lang } from "../texts/i18n";
import { card, partsLines, visitLines, whenText, withMarker } from "./card";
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
  /** Manual approval: the salon has not answered by the start of the visit (decision 122). */
  | { kind: "unanswered"; booking: Booking; refundMinor: number }
  /** `moves`: the whole visit to several masters was moved at once. */
  | { kind: "rescheduled"; booking: Booking; before: Moment; moves?: readonly { booking: Booking; before: Moment }[] }
  /** By the client (cancelled_client) or the salon (cancelled_salon), from the booking's status. */
  | { kind: "cancelled"; booking: Booking; refundMinor: number; /** all bookings of a visit to several masters */ whole?: boolean }
  /** «Майстер не може працювати» (F-A8): the visit goes to another master at the same time … */
  | { kind: "masterChanged"; booking: Booking; oldMasterId: string }
  /** … or is cancelled with an apology. */
  | { kind: "masterAway"; booking: Booking; refundMinor: number; /** an unpaid or unapproved visit falls as a whole */ whole?: boolean }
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
  /** What the message is about: the booking, or all bookings of a visit to several masters, in time order. */
  rows: Booking[];
  items: Map<string, BookingItem[]>;
  client: Client | null;
  masterName: (id: string) => string;
  /** One service of a prepaid visit was cancelled: the prepayment that stays for the others. */
  keptMinor: number;
}

export async function notify(deps: NotifyDeps, event: NotifyEvent, actor: Actor): Promise<void> {
  try {
    await deliver(deps, event, actor);
  } catch (e) {
    logError("bot", e, { kind: `notify:${event.kind}` });
  }
}

/** Which bookings of a visit the event concerns. They change together, in one batch, so status and moment are the same. */
async function rowsOf(deps: NotifyDeps, event: NotifyEvent): Promise<Booking[]> {
  const b = event.booking;
  if (event.kind === "rescheduled") return (event.moves ?? [event]).map((m) => m.booking);
  const single = ((event.kind === "cancelled" || event.kind === "masterAway") && !event.whole) || event.kind === "masterChanged" || event.kind === "reviewLow";
  if (!b.groupId || single) return [b];
  const all = await visitBookings(deps.db, deps.tenant.id, b);
  if (event.kind === "refundFailed" || event.kind === "payMismatch") return all;
  const same = all.filter((x) => x.status === b.status && x.updatedAt === b.updatedAt);
  return same.length > 0 ? same : [b];
}

async function deliver(deps: NotifyDeps, event: NotifyEvent, actor: Actor): Promise<void> {
  const { db, tenant, env } = deps;
  const b = event.booking;
  const rows = await rowsOf(deps, event);
  const [items, client, staff, catalog] = await Promise.all([
    bookingItemsFor(
      db,
      tenant.id,
      rows.map((x) => x.id),
    ),
    getClient(db, tenant.id, b.clientId),
    staffOf(db, tenant.id),
    deps.source.catalog(tenant),
  ]);
  const view: View = {
    booking: b,
    rows,
    items,
    client,
    masterName: (id) => masterNameOf(catalog, id),
    keptMinor:
      event.kind === "cancelled" && !event.whole && b.groupId && event.refundMinor > 0
        ? (await visitBookings(db, tenant.id, b)).filter((x) => x.id !== b.id && (x.status === "confirmed" || x.status === "pending_approval")).reduce((n, x) => n + x.prepayMinor, 0)
        : 0,
  };
  const messages = compose(deps, event, view);
  if (messages.length === 0) return;

  const clientUser = client?.tgId != null && messages.some((m) => m.audience.to === "client") ? await getUser(db, client.tgId) : null;
  const send: SendDeps = { api: botApi(env), db, sleep: deps.sleep };
  const demo = tenant.mode === "demo";
  // In the demo one visitor is everybody: as the admin they still see what the masters receive.
  const notActor = (tgId: number, to: "admins" | "master") => actor.as === "client" || tgId !== actor.tgId || (demo && to === "master" && actor.as === "admin");

  for (const m of messages) {
    const a = m.audience;
    // Demo: the visitor sees what every master gets, not only the one whose screen they have.
    const forMaster = (s: (typeof staff)[number], id: string) => s.role === "master" && (s.masterId === id || (demo && s.tgId === tenant.ownerTgId));
    const marker = (lang: Lang) => (!demo || a.to === "client" ? null : a.to === "admins" ? t(lang, "msg.adm.demo") : t(lang, "msg.m.demo.name", { master: escapeHtml(view.masterName(a.masterId)) }));
    const recipients: { tgId: number; lang: Lang; masterId?: string | null }[] =
      a.to === "client"
        ? clientUser && !clientUser.botBlocked
          ? [{ tgId: clientUser.tgId, lang: clientUser.lang }]
          : []
        : staff
            .filter((s) => !s.botBlocked && notActor(s.tgId, a.to === "admins" ? "admins" : "master") && (a.to === "admins" ? s.role === "admin" : forMaster(s, a.masterId)))
            .map((s) => ({ tgId: s.tgId, lang: s.lang, masterId: s.masterId }));
    for (const r of recipients) {
      const built = await m.build(r.lang);
      // «Мій день» opens the visitor's own master: of no use under another master's message.
      const kb = a.to === "master" && r.masterId !== a.masterId ? undefined : built.kb;
      const full = withMarker(built.text, marker(r.lang));
      const options = kb ? { reply_markup: kb } : {};
      await (m.photo ? sendPhoto(send, r.tgId, m.photo, full, options) : sendMessage(send, r.tgId, full, options));
    }
  }
}

// ---------- texts ----------

function servicesOf(v: View, lang: Lang, rows: readonly Booking[] = v.rows): string {
  return rows.flatMap((r) => v.items.get(r.id) ?? []).map((i) => (lang === "en" ? i.nameEn : i.nameUk)).join(", ");
}

function clientName(v: View): string {
  return v.client?.name ?? "";
}

/** The salon's own cover by its Telegram file id, else the niche's one as JPEG: photos by address must be JPEG to be safe. `npm run media` makes both. */
function coverPhoto(env: Env, tenant: Tenant): string | undefined {
  if (tenant.cover) return tenant.cover.slice(3);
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
  const visit = (lang: Lang, o: { address?: boolean } = {}) =>
    partsLines(
      v.rows.map((r) => ({ startAt: r.startAt, endAt: r.endAt, services: servicesOf(v, lang, [r]), master: v.masterName(r.masterId) })),
      o.address ? localAddress(tenant, lang) : null,
      tz,
      lang,
    );
  /** One booking without the master's name: for the master, or where the title names them. */
  const own = (lang: Lang, r: Booking, at: { startAt: number; endAt: number } = r) => visitLines({ startAt: at.startAt, endAt: at.endAt, services: servicesOf(v, lang, [r]) }, tz, lang);
  const sums = v.rows.reduce((s, r) => ({ totalMinor: s.totalMinor + r.totalMinor, prepayMinor: s.prepayMinor + r.prepayMinor }), { totalMinor: 0, prepayMinor: 0 });
  const partRefund = (lang: Lang, minor: number) => t(lang, "msg.cancelled.refund.part", { prepay: formatPrice(minor, lang), rest: formatPrice(v.keptMinor, lang) });
  const refundLine = (lang: Lang, minor: number) => minor > 0 && (v.keptMinor > 0 ? partRefund(lang, minor) : t(lang, "msg.salon-cancel.refund", { prepay: formatPrice(minor, lang) }));

  const booked: Outgoing = {
    audience: { to: "client" },
    photo: coverPhoto(env, tenant),
    async build(lang) {
      const kb = new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(env, "/my"));
      const maps = directionsUrl(tenant);
      if (maps) kb.url(t(lang, "msg.booked.directions"), maps);
      const ics = await icsUrl(env, b.id);
      if (ics) kb.row().url(t(lang, "msg.booked.calendar"), `${ics}&l=${lang}`);
      return { text: card(t(lang, "msg.booked.title", { salon_short: tenant.name }), visit(lang, { address: true }), [paymentLine(sums, lang)]), kb };
    },
  };

  const admNew = (pending: boolean): Outgoing => ({
    audience: { to: "admins" },
    build(lang) {
      const phone = v.client?.phone;
      const text = card(t(lang, pending ? "msg.adm.pending" : "msg.adm.new", client), [...visit(lang), phone && escapeHtml(phone)], [paymentLine(sums, lang)]);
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

  const masterNew = (r: Booking): Outgoing => ({
    audience: { to: "master", masterId: r.masterId },
    build: (lang) => ({ text: card(t(lang, "msg.m.new", client), own(lang, r)), kb: masterOpen(lang) }),
  });

  const masterCancel = (r: Booking, masterId = r.masterId, at: { startAt: number; endAt: number } = r): Outgoing => ({
    audience: { to: "master", masterId },
    build: (lang) => ({ text: card(t(lang, "msg.m.cancel", client), own(lang, r, at)), kb: masterOpen(lang) }),
  });
  const mastersNew = v.rows.map(masterNew);

  switch (event.kind) {
    case "created":
      if (b.status === "confirmed") return [booked, admNew(false), ...mastersNew];
      if (b.status === "pending_approval") return [admNew(true)];
      return [];

    case "approved":
      return [booked, ...mastersNew];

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

    case "unanswered":
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.unanswered.title"), visit(lang), [refundLine(lang, event.refundMinor), t(lang, "msg.declined.text")]),
            kb: rebook(lang, "msg.other-time"),
          }),
        },
        {
          audience: { to: "admins" },
          build: (lang) => ({
            text: card(t(lang, "msg.adm.unanswered", client), visit(lang), [event.refundMinor > 0 && t(lang, "msg.adm.cancel.refund", { prepay: formatPrice(event.refundMinor, lang) })]),
            kb: adminOpen(lang),
          }),
        },
      ];

    case "rescheduled": {
      const moves = event.moves ?? [event];
      const was = (lang: Lang, list: readonly { before: Moment }[]) => {
        const startAt = Math.min(...list.map((m) => m.before.startAt));
        const endAt = Math.max(...list.map((m) => m.before.endAt));
        // Parts on different days: the first one names the visit.
        const when = whenText(localDate(startAt, tz) === localDate(endAt, tz) ? { startAt, endAt } : { startAt }, tz, lang);
        return `<s>${t(lang, "msg.card.moved", { when })}</s>`;
      };
      const out: Outgoing[] = [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.rescheduled.title"), visit(lang, { address: true })),
            kb: new InlineKeyboard().webApp(t(lang, "msg.booked.my"), webAppUrl(env, "/my")),
          }),
        },
        { audience: { to: "admins" }, build: (lang) => ({ text: card(t(lang, "msg.adm.resch", client), [was(lang, moves), ...visit(lang)]), kb: adminOpen(lang) }) },
      ];
      for (const m of moves) {
        const r = m.booking;
        if (m.before.masterId !== r.masterId) out.push(masterCancel(r, m.before.masterId, m.before), masterNew(r));
        // The visit moved, but not this master's part: nothing changed for them (NT-11).
        else if (m.before.startAt !== r.startAt || m.before.endAt !== r.endAt) out.push({ audience: { to: "master", masterId: r.masterId }, build: (lang) => ({ text: card(t(lang, "msg.m.resch", client), [was(lang, [m]), ...own(lang, r)]), kb: masterOpen(lang) }) });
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
          const footer = refund > 0 && v.keptMinor > 0 ? partRefund(lang, refund) : refund > 0 ? t(lang, "msg.cancelled.refund", { prepay: formatPrice(refund, lang) }) : t(lang, "msg.cancelled.text");
          return { text: card(t(lang, "msg.cancelled.title"), visit(lang), [footer]), kb: rebook(lang, "msg.cancelled.again") };
        },
      };
      const toAdmins: Outgoing = {
        audience: { to: "admins" },
        build: (lang) => ({
          text: card(t(lang, "msg.adm.cancel", client), visit(lang), [
            v.rows.some((r) => r.lateCancel) && t(lang, "msg.adm.cancel.late"),
            refund > 0 && t(lang, "msg.adm.cancel.refund", { prepay: formatPrice(refund, lang) }),
          ]),
          kb: adminOpen(lang),
        }),
      };
      return [toClient, toAdmins, ...v.rows.map((r) => masterCancel(r))];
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
        masterCancel(b, event.oldMasterId),
        masterNew(b),
      ];

    case "masterAway":
      return [
        {
          audience: { to: "client" },
          build: (lang) => ({
            text: card(t(lang, "msg.master-sick.title", { master: v.masterName(b.masterId) }), event.whole ? visit(lang) : own(lang, b), [
              refundLine(lang, event.refundMinor),
              t(lang, "msg.master-sick.again"),
            ]),
            kb: rebook(lang, "msg.other-time"),
          }),
        },
        ...v.rows.map((r) => masterCancel(r)),
      ];

    case "paid": {
      const paid = admMoney("msg.adm.paid", event.amountMinor);
      // With manual approval the client is told once the salon approves.
      if (b.status === "pending_approval") return [paid, admNew(true)];
      return b.status === "confirmed" ? [booked, paid, ...mastersNew] : [paid];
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
