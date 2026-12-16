// S-MY (F-C5, C-09): «Майбутні / Минулі». The nearest booking is open with its buttons, the others open on a tap;
// «Повторити» offers the last visit again. Past visits: «Оцінити» and «Обрати час».
// Cancel: D-CANCEL / D-CANCEL-LATE sheet (moving is offered first) → optimistic removal, rollback + toast on error.
// Reschedule: S-TIME in reschedule mode with the same services and master → D-RESCH there.
import { CalendarPlus, CalendarSync, History, Navigation, Star } from "lucide-react";
import { useState } from "react";
import type { BookingDto, SalonDto } from "../../../../shared/types";
import { useCancelBooking } from "../../api/mutations";
import { useMyBookings, useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { TabBar } from "../../components/TabBar";
import { toast } from "../../components/Toast";
import { beforeDeadline, bookingServices, draftFromBooking, mapsUrl } from "../../lib/booking";
import { resetDraft } from "../../lib/draft";
import { dateShort, dayWord, duration, price, time } from "../../lib/format";
import { forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";

type Tab = "upcoming" | "past";
/** The tab survives a trip to S-TIME and back. */
let lastTab: Tab = "upcoming";

/** Prepayment that was actually paid: without it the booking would still wait for the payment. */
const paidDeposit = (b: BookingDto) => (b.status === "confirmed" || b.status === "pending_approval" ? b.prepayMinor : 0);
/** The client may still move it: before the deadline, and not while the payment is open. */
const canMove = (b: BookingDto) => beforeDeadline(b) && b.status !== "pending_payment";

export function startReschedule(b: BookingDto, salon: SalonDto): void {
  resetDraft({ ...draftFromBooking(b, salon, "reschedule"), reschedule: b.id, step: "/book/time" });
  forward("/book/time");
}

export function startRebook(b: BookingDto, salon: SalonDto): void {
  const d = draftFromBooking(b, salon, "rebook");
  if (d.services.length === 0) {
    resetDraft();
    forward("/book/services");
    return;
  }
  resetDraft({ ...d, step: "/book/time" });
  forward("/book/time");
}

function MasterFace({ b, salon, size }: { b: BookingDto; salon: SalonDto; size: number }) {
  const i = salon.masters.findIndex((m) => m.id === b.masterId);
  return <Avatar name={b.masterName} photo={salon.masters[i]?.photo ?? null} size={size} index={Math.max(0, i)} />;
}

function UpcomingCard({ b, salon, open, onOpen, onCancel }: { b: BookingDto; salon: SalonDto; open: boolean; onOpen: () => void; onCancel: (b: BookingDto) => void }) {
  const t = useT();
  const lang = t.lang;
  const route = mapsUrl(salon);
  const head = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`tnum block font-bold tracking-[-0.02em] ${open ? "text-[24px] leading-7" : "text-[20px] leading-6"} first-letter:uppercase`}>
          {t("s.when", { day: dayWord(b.startAt, salon.timezone, lang), time: time(b.startAt, salon.timezone, lang) })}
        </span>
        {open || b.status !== "confirmed" ? <StatusBadge status={b.status} /> : <Chevron />}
      </div>
      <InfoRow left={<MasterFace b={b} salon={salon} size={open ? 50 : 44} />} value={bookingServices(b, lang)} note={`${b.masterName} · ${duration((b.endAt - b.startAt) / 60_000, lang)} · ${price(b.totalMinor, lang)}`} />
    </>
  );
  if (!open) {
    return (
      <button type="button" aria-expanded={false} onClick={onOpen} className="pressable flex flex-col gap-2.5 rounded-lg bg-surface p-4 text-left">
        {head}
      </button>
    );
  }
  return (
    <Card className="flex flex-col gap-3 px-4 pb-1.5 pt-4">
      {head}
      {b.status === "pending_payment" && (
        <Button block onClick={() => forward(`/pay/${b.id}`)}>
          {t("s.pay.back")}
        </Button>
      )}
      <div className="flex gap-2">
        {route && (
          <Button variant="soft" className="min-w-0 flex-1 !px-2" icon={<Navigation size={18} aria-hidden="true" />} onClick={() => openLink(route)}>
            {t("s.home.directions")}
          </Button>
        )}
        {canMove(b) && (
          <Button variant="soft" className="min-w-0 flex-1 !px-2" icon={<CalendarSync size={18} aria-hidden="true" />} onClick={() => startReschedule(b, salon)}>
            {t("s.my.reschedule")}
          </Button>
        )}
      </div>
      <Button variant="plain" block className="-mt-2" onClick={() => onCancel(b)}>
        {t("d.cancel.cta")}
      </Button>
    </Card>
  );
}

function PastCard({ b, salon }: { b: BookingDto; salon: SalonDto }) {
  const t = useT();
  const lang = t.lang;
  const done = b.status === "completed";
  return (
    <Card className="flex flex-col gap-3 p-4">
      <InfoRow
        left={<MasterFace b={b} salon={salon} size={46} />}
        value={bookingServices(b, lang)}
        note={`${b.masterName} · ${dateShort(b.startAt, salon.timezone, lang)}`}
        right={
          !done ? (
            <StatusBadge status={b.status} />
          ) : b.reviewed ? (
            <span className="t-footnote flex shrink-0 items-center gap-1 font-semibold text-text-muted">
              <Star size={16} className="fill-accent text-accent" aria-hidden="true" />
              {t("s.my.rated")}
            </span>
          ) : null
        }
      />
      <div className="flex gap-2">
        {done && !b.reviewed && (
          <Button className="min-w-0 flex-1" icon={<Star size={18} aria-hidden="true" />} onClick={() => forward(`/review/${b.id}`)}>
            {t("s.my.rate")}
          </Button>
        )}
        <Button variant="soft" className="min-w-0 flex-1" onClick={() => startRebook(b, salon)}>
          {t("s.my.again")}
        </Button>
      </div>
    </Card>
  );
}

export function MyBookings() {
  const t = useT();
  const lang = t.lang;
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (v: Tab) => {
    lastTab = v;
    setTabState(v);
  };
  const salon = useSalon();
  const list = useMyBookings(tab);
  const past = useMyBookings("past");
  const cancel = useCancelBooking();
  const [asking, setAsking] = useState<BookingDto | null>(null);
  /** Opened card; null — the unpaid one or the nearest. */
  const [openId, setOpenId] = useState<string | null>(null);

  const s = salon.data;
  const error = salon.error ?? list.error;
  const last = past.data?.find((b) => b.status === "completed");
  // The one waiting for its payment comes first: its time is held for a few minutes only.
  const shown = (list.data?.find((b) => b.id === openId) ?? list.data?.find((b) => b.status === "pending_payment") ?? list.data?.[0])?.id;

  const confirmCancel = () => {
    const b = asking;
    if (!b) return;
    setAsking(null);
    haptic.medium();
    cancel.mutate(b.id, {
      onSuccess: (r) => toast("success", r.refundMinor > 0 ? t("t.cancelled.refund", { prepay: price(r.refundMinor, lang) }) : t("t.cancelled")),
    });
  };

  // An unpaid booking is never cancelled «late» (decision 78).
  const late = asking ? !beforeDeadline(asking) && asking.status !== "pending_payment" : false;
  const deposit = asking ? paidDeposit(asking) : 0;
  const n = s?.rules.cancelDeadlineH ?? 0;
  const cancelText = !asking || !s
    ? ""
    : late
      ? deposit > 0
        ? t("d.cancel.late", { N: n, prepay: price(deposit, lang) })
        : t("d.cancel.late.free", { N: n })
      : t("d.cancel.text", { date: dateShort(asking.startAt, s.timezone, lang), time: time(asking.startAt, s.timezone, lang) });

  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <StepHeader title={t("tab.my")} />
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "upcoming", label: t("s.my.upcoming") },
            { value: "past", label: t("s.my.past") },
          ]}
        />
        {error ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : list.refetch())} />
        ) : !s || !list.data ? (
          <>
            <Skeleton className="h-52" />
            <Skeleton className="h-28" />
          </>
        ) : list.data.length === 0 ? (
          <Card>
            <EmptyState icon={tab === "upcoming" ? CalendarPlus : History} text={t(tab === "upcoming" ? "s.my.empty" : "s.my.empty.past")} />
          </Card>
        ) : tab === "upcoming" ? (
          list.data.map((b) => (
            <UpcomingCard
              key={b.id}
              b={b}
              salon={s}
              open={b.id === shown}
              onOpen={() => {
                haptic.select();
                setOpenId(b.id);
              }}
              onCancel={setAsking}
            />
          ))
        ) : (
          list.data.map((b) => <PastCard key={b.id} b={b} salon={s} />)
        )}
        {tab === "upcoming" && s && list.data && last && (
          <div className="flex items-center gap-3 rounded-lg bg-tint p-4">
            <MasterFace b={last} salon={s} size={48} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-footnote">{t("s.my.repeat")}</span>
              <span className="t-body line-clamp-2 font-bold leading-5">{bookingServices(last, lang)}</span>
            </span>
            <button type="button" onClick={() => startRebook(last, s)} className="pressable t-callout h-11 shrink-0 rounded-md bg-surface px-3.5 font-bold text-accent">
              {t("s.my.again")}
            </button>
          </div>
        )}
      </div>

      <BottomSheet open={asking !== null} onClose={() => setAsking(null)} title={cancelText}>
        {asking && s && (
          <div className="flex flex-col gap-2.5">
            <Card className="p-4">
              <InfoRow left={<MasterFace b={asking} salon={s} size={46} />} value={bookingServices(asking, lang)} note={`${asking.masterName} · ${price(asking.totalMinor, lang)}`} />
            </Card>
            {!late && deposit > 0 && <p className="t-footnote px-2 text-text-muted">{t("d.cancel.refund", { prepay: price(deposit, lang) })}</p>}
            {canMove(asking) && (
              <Button size="lg" block icon={<CalendarSync size={19} aria-hidden="true" />} onClick={() => (setAsking(null), startReschedule(asking, s))}>
                {t("d.cancel.move")}
              </Button>
            )}
            <Button size="lg" variant="danger" block onClick={confirmCancel}>
              {t("d.cancel.cta")}
            </Button>
            <Button size="lg" variant="plain" block onClick={() => setAsking(null)}>
              {t("d.cancel.keep")}
            </Button>
          </div>
        )}
      </BottomSheet>
      <TabBar
        action={{
          label: t("s.home.cta"),
          onClick: () => {
            resetDraft();
            forward("/book/services");
          },
        }}
      />
    </Screen>
  );
}
