// S-ADM-BOOKING (F-A2): client with call / message, the time, details, the client's card and the actions the booking
// allows right now. «Прийшов / Не прийшов» appear only after the start.
// Cancelling asks first (D-ADM-CANCEL); moving picks a master and a time in the same sheet.
import { CalendarSync, Check, Clock, History, MessageCircle, Phone, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { AdminBookingCardDto, AdminMasterDto } from "../../../../shared/types";
import { MINUTE_MS, utcToLocal } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { useAdminCard, useBookingAction, usePreloadCards, useRemindNow, type BookingAction } from "../../api/admin";
import { useMe } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { StatusBadge } from "../../components/StatusBadge";
import { SummaryRow } from "../../components/SummaryRow";
import { VisitCarousel } from "../../components/VisitCarousel";
import { dateShort, dayWord, price, time, timeRange } from "../../lib/format";
import { forward } from "../../lib/nav";
import { holdsTime } from "../../lib/schedule";
import { openTelegramLink } from "../../lib/telegram";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { TimePicker } from "./TimePicker";

const LINK = "pressable inline-flex h-[52px] min-w-0 flex-1 items-center justify-center gap-2 rounded-[20px] bg-fill px-3 t-body font-semibold text-accent";

export function CallLink({ phone }: { phone: string }) {
  const t = useT();
  return (
    <a href={`tel:${phone}`} className={LINK}>
      <Phone size={18} aria-hidden="true" />
      {t("adm.b.call")}
    </a>
  );
}

/** «Подзвонити» · «Написати»: whatever contact there is. */
export function ContactLinks({ phone, username }: { phone: string | null; username: string | null }) {
  const t = useT();
  if (!phone && !username) return null;
  return (
    <div className="flex gap-2.5">
      {phone && <CallLink phone={phone} />}
      {username && (
        <button type="button" className={LINK} onClick={() => openTelegramLink(`https://t.me/${username}`)}>
          <MessageCircle size={18} aria-hidden="true" />
          {t("adm.b.message")}
        </button>
      )}
    </div>
  );
}

interface Props {
  id: string | null;
  masters: AdminMasterDto[];
  tz: string;
  onClose: () => void;
}

export function BookingSheet({ id, masters, tz, onClose }: Props) {
  // The last card stays while the sheet slides away.
  const [shown, setShown] = useState<string | null>(id);
  /** Another booking of the same visit: the slide in view. */
  const [other, setOther] = useState<string | null>(null);
  useEffect(() => {
    if (id) {
      setShown(id);
      setOther(null);
    }
  }, [id]);
  const card = useAdminCard(other ?? id ?? shown);
  const t = useT();
  const missing = card.error instanceof ApiError && card.error.code === "NOT_FOUND";
  return (
    <BottomSheet open={id !== null} onClose={onClose}>
      {missing ? (
        <p className="t-body py-8 text-center text-text-muted">{t("adm.b.missing")}</p>
      ) : card.error && !card.data ? (
        <ScreenError error={card.error} onRetry={() => card.refetch()} />
      ) : card.data ? (
        <CardBody key={card.data.booking.id} card={card.data} masters={masters} tz={tz} onClose={onClose} onOpen={setOther} />
      ) : (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-[52px] w-full rounded-[20px]" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}
    </BottomSheet>
  );
}

function CardBody({ card, masters, tz, onClose, onOpen }: { card: AdminBookingCardDto; masters: AdminMasterDto[]; tz: string; onClose: () => void; onOpen: (id: string) => void }) {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const { booking: b, client: c } = card;
  const [mode, setMode] = useState<"main" | "cancel" | "move">("main");
  const [masterId, setMasterId] = useState(b.masterId);
  const [date, setDate] = useState(() => utcToLocal(Math.max(b.startAt, Date.now()), tz).date);
  const [startAt, setStartAt] = useState<number | null>(null);

  usePreloadCards(card.visit.map((v) => v.id));
  const nameOf = (mid: string) => masters.find((m) => m.id === mid)?.name ?? "";
  const action = useBookingAction("admin", { tz, master: nameOf(masterId) });
  const remind = useRemindNow();
  const demo = useMe().data?.mode === "demo";
  const busy = action.isPending ? action.variables?.action : null;
  const run = (a: BookingAction, extra: { startAt?: number; master?: string; scope?: "one" | "visit" } = {}, close = false) =>
    action.mutate({ id: b.id, action: a, version: b.version, ...extra }, { onSuccess: close ? onClose : undefined });

  const when = { date: dateShort(b.startAt, tz, lang), time: time(b.startAt, tz, lang) };

  // The client's other masters of the same visit (decision 113) that can still be cancelled together with this one.
  const ahead = card.visit.filter((v) => v.startAt > now && holdsTime(v));

  if (mode === "cancel") {
    return (
      <div className="flex flex-col gap-4">
        <p className="t-body px-2">{t(b.source === "phone" ? "d.adm_cancel.phone" : b.prepayMinor > 0 && (b.status === "confirmed" || b.status === "pending_approval") ? "d.adm_cancel.refund" : "d.adm_cancel", { client: b.clientName, ...when })}</p>
        <Button size="lg" variant="danger" block loading={busy === "cancel" && action.variables?.scope !== "visit"} disabled={action.isPending} onClick={() => run("cancel", {}, true)}>
          {t(ahead.length > 0 && b.status === "confirmed" ? "d.adm_cancel.one" : "d.cancel.cta")}
        </Button>
        {/* An unpaid visit is one invoice: the server cancels all of it anyway. */}
        {ahead.length > 0 && b.status === "confirmed" && (
          <Button size="lg" variant="danger" block loading={busy === "cancel" && action.variables?.scope === "visit"} disabled={action.isPending} onClick={() => run("cancel", { scope: "visit" }, true)}>
            {t("d.adm_cancel.all")}
          </Button>
        )}
        <Button size="lg" variant="soft" block onClick={() => setMode("main")}>
          {t("d.cancel.keep")}
        </Button>
      </div>
    );
  }

  if (mode === "move") {
    const able = masters.filter((m) => m.id === b.masterId || (m.visible && b.items.every((i) => m.serviceIds.includes(i.serviceId))));
    const master = able.find((m) => m.id === masterId);
    return (
      <div className="flex flex-col gap-4">
        <h2 className="t-title px-2">{t("s.time.title.resch")}</h2>
        {able.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {able.map((m) => (
              <SlotChip
                key={m.id}
                wide
                label={m.name}
                selected={m.id === masterId}
                onClick={() => {
                  setMasterId(m.id);
                  setStartAt(null);
                }}
              />
            ))}
          </div>
        )}
        {master && (
          <Card className="p-4">
          <TimePicker
            master={master}
            tz={tz}
            durationMin={Math.round((b.endAt - b.startAt) / MINUTE_MS)}
            ignoreId={b.id}
            date={date}
            onDate={(d) => {
              setDate(d);
              setStartAt(null);
            }}
            value={startAt}
            onPick={setStartAt}
          />
          </Card>
        )}
        <div className="sticky bottom-0 flex flex-col gap-2.5 bg-bg pt-2">
          <Button
            size="lg"
            block
            disabled={startAt === null || (startAt === b.startAt && masterId === b.masterId)}
            loading={busy === "reschedule"}
            onClick={() => startAt !== null && run("reschedule", { startAt, master: masterId }, true)}
          >
            {startAt === null ? t("adm.b.reschedule") : t("d.resch.cta", { new_time: time(startAt, tz, lang) })}
          </Button>
          <Button variant="soft" block onClick={() => setMode("main")}>
            {t("d.resch.keep")}
          </Button>
        </div>
      </div>
    );
  }

  const started = b.startAt <= now;
  const going = started && b.endAt > now && b.status === "confirmed";
  const future = !started && holdsTime(b);
  const paymentOf = (v: { totalMinor: number; prepayMinor: number }) => {
    const total = price(v.totalMinor, lang);
    return v.prepayMinor <= 0 ? t("adm.b.pay_onsite", { total }) : v.prepayMinor >= v.totalMinor ? t("adm.b.pay_full", { total }) : t("adm.b.pay_prepay", { total, prepay: price(v.prepayMinor, lang) });
  };
  const slides = [...card.visit, { ...b, services: b.items.map((i) => i.name) }].sort((x, y) => x.startAt - y.startAt);
  const slide = (id: string) => {
    const v = slides.find((x) => x.id === id);
    if (!v) return null;
    return (
      <span className="flex flex-col gap-3">
        <span className="flex items-center gap-3">
          <MasterFace id={v.masterId} masters={masters} />
          <span className="t-headline min-w-0 flex-1 truncate">{nameOf(v.masterId)}</span>
          {!holdsTime(v) && <StatusBadge status={v.status} />}
        </span>
        <span className="flex flex-col">
          <span className="t-callout text-text-muted">{dayWord(v.startAt, tz, lang, now)}</span>
          <span className="t-title tnum">{timeRange(v.startAt, v.endAt, tz, lang)}</span>
        </span>
        <span className="flex flex-col">
          <span className="t-callout">{v.services.map((x) => x[lang]).join(", ")}</span>
          <span className="t-footnote tnum text-text-muted">{paymentOf(v)}</span>
        </span>
      </span>
    );
  };
  const hasCard = !b.synthetic || c.visits + c.noShows + card.history.length > 0;
  return (
    <div className="flex flex-col gap-2.5">
      <header className="flex items-start justify-between gap-3 px-2">
        <div className="flex min-w-0 flex-col">
          <h2 className="t-title [overflow-wrap:anywhere]">{b.clientName}</h2>
          {c.phone && <span className="t-body tnum text-text-muted">{c.phone}</span>}
        </div>
        {going ? (
          <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-ok-bg px-2.5 text-[13px] font-bold leading-4 text-ok-text">
            <Clock size={14} strokeWidth={2.4} aria-hidden="true" />
            {t("adm.now")}
          </span>
        ) : (
          <StatusBadge status={b.status} />
        )}
      </header>

      <ContactLinks phone={c.phone} username={c.username} />

      {slides.length > 1 ? (
        <section className="flex flex-col gap-2.5">
          <h3 className="t-headline px-2 pt-1.5">{t("adm.b.visit", { n: Math.max(2, new Set(slides.map((v) => v.masterId)).size) })}</h3>
          <VisitCarousel ids={slides.map((v) => v.id)} selected={b.id} onSelect={onOpen} label={t("adm.b.visit", { n: slides.length })} render={slide} />
        </section>
      ) : (
      <Card className="divide-y divide-border px-4 py-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-3">
          <span className="t-title tnum">{timeRange(b.startAt, b.endAt, tz, lang)}</span>
          <span className="t-callout">{dayWord(b.startAt, tz, lang, now)}</span>
        </div>
        <SummaryRow label={t("adm.b.services")} value={b.items.map((i) => i.name[lang]).join(", ")} />
        <SummaryRow label={t("adm.b.master")} value={nameOf(b.masterId)} />
        <SummaryRow label={t("adm.b.payment")} value={<span className="tnum">{paymentOf(b)}</span>} />
        <SummaryRow label={t("adm.b.source")} value={t(b.source === "phone" ? "adm.b.source.phone" : "adm.b.source.telegram")} />
      </Card>
      )}

      {hasCard && (
        <Card onClick={() => forward(`/admin/clients/${encodeURIComponent(c.id)}`)} className="px-4 py-3">
          <InfoRow
            left={<IconTile icon={History} size={48} quiet />}
            value={t("adm.cl.card")}
            note={[t.plural("adm.b.visits", c.visits), t.plural("adm.b.no_shows", c.noShows), c.lateCancels > 0 ? t.plural("adm.b.late", c.lateCancels) : null].filter(Boolean).join(" · ")}
            right={<Chevron />}
          />
        </Card>
      )}

      {b.status === "pending_approval" && (
        <div className="flex gap-2.5">
          <Button size="lg" className="flex-1" loading={busy === "approve"} disabled={action.isPending} onClick={() => run("approve")}>
            {t("adm.b.approve")}
          </Button>
          <Button size="lg" variant="danger" className="flex-1" loading={busy === "decline"} disabled={action.isPending} onClick={() => run("decline", {}, true)}>
            {t("adm.b.decline")}
          </Button>
        </div>
      )}
      {future && (!b.synthetic || b.status !== "pending_approval") && (
        <div className="flex gap-2.5">
          {!b.synthetic && (
            <Button size="lg" variant={b.status === "pending_approval" ? "soft" : "primary"} className="flex-1" icon={<CalendarSync size={20} aria-hidden="true" />} disabled={action.isPending} onClick={() => setMode("move")}>
              {t("adm.b.reschedule")}
            </Button>
          )}
          {b.status !== "pending_approval" && (
            <Button size="lg" variant="danger" className="flex-1" disabled={action.isPending} onClick={() => setMode("cancel")}>
              {t("d.cancel.cta")}
            </Button>
          )}
        </div>
      )}
      {demo && future && !b.synthetic && b.status === "confirmed" && c.hasTelegram && (
        <Button size="lg" variant="soft" block loading={remind.isPending} onClick={() => remind.mutate(b.id)}>
          {t("adm.b.remind")}
        </Button>
      )}
      {started && <AttendanceButtons status={b.status} busy={busy} size="lg" onMark={(a) => run(a)} />}
      {started && b.status === "confirmed" && <p className="t-footnote px-2 text-text-muted">{t("adm.b.mark_note")}</p>}
    </div>
  );
}

function MasterFace({ id, masters }: { id: string; masters: AdminMasterDto[] }) {
  const i = masters.findIndex((m) => m.id === id);
  return <Avatar name={masters[i]?.name ?? ""} photo={masters[i]?.photo ?? null} size={40} index={Math.max(0, i)} />;
}

/** «Прийшов» / «Не прийшов»: the mark already made is not offered again, the other one can fix a mistake. */
export function AttendanceButtons({ status, busy, size, onMark }: { status: string; busy?: string | null; size?: "md" | "lg"; onMark: (a: "arrived" | "no-show") => void }) {
  const t = useT();
  const arrived = status === "confirmed" || status === "no_show";
  const noShow = status === "confirmed" || status === "completed";
  if (!arrived && !noShow) return null;
  return (
    <div className="flex gap-2.5">
      {arrived && (
        <Button size={size} className="flex-1" icon={<Check size={20} aria-hidden="true" />} loading={busy === "arrived"} disabled={!!busy} onClick={() => onMark("arrived")}>
          {t("adm.b.arrived")}
        </Button>
      )}
      {noShow && (
        <Button size={size} variant="danger" className="flex-1" icon={<X size={20} aria-hidden="true" />} loading={busy === "no-show"} disabled={!!busy} onClick={() => onMark("no-show")}>
          {t("adm.b.no_show")}
        </Button>
      )}
    </div>
  );
}
