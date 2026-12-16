// S-MY (F-C5, C-09): «Майбутні / Минулі». The nearest booking is open with its buttons, the others open on a tap;
// «Повторити» offers the last visit again. Past visits: «Оцінити» and «Обрати час».
// Cancel: D-CANCEL / D-CANCEL-LATE sheet (moving is offered first) → optimistic removal, rollback + toast on error.
// Reschedule: S-TIME in reschedule mode with the same services and master → D-RESCH there.
import { CalendarPlus, CalendarSync, History, Navigation, Star, UsersRound } from "lucide-react";
import { useState } from "react";
import type { BookingDto, SalonDto } from "../../../../shared/types";
import { useCancelBooking } from "../../api/mutations";
import { useMyBookings, useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { IconTile } from "../../components/IconTile";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { TabBar } from "../../components/TabBar";
import { toast } from "../../components/Toast";
import { MasterAvatar, VisitPartRow } from "../../components/VisitParts";
import { beforeDeadline, bookingServices, draftFromBooking, mapsUrl } from "../../lib/booking";
import { resetDraft } from "../../lib/draft";
import { dateShort, dayWord, duration, price, time, timeRange } from "../../lib/format";
import { forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { days, groupVisits, span, visitWhen } from "../../lib/visit";
import { useT } from "../../texts";

type Tab = "upcoming" | "past";
/** The tab survives a trip to S-TIME and back. */
let lastTab: Tab = "upcoming";

/** Prepayment that was actually paid: without it the booking would still wait for the payment. */
const paidDeposit = (b: BookingDto) => (b.status === "confirmed" || b.status === "pending_approval" ? b.prepayMinor : 0);
/** The client may still move it: before the deadline, and not while the payment is open. */
const canMove = (b: BookingDto) => beforeDeadline(b) && b.status !== "pending_payment";

/** One booking → S-TIME; a whole visit to several masters → timetables for all of them. */
export function startReschedule(visit: BookingDto[], salon: SalonDto): void {
  const b = visit[0];
  if (!b) return;
  if (visit.length > 1) {
    resetDraft({ services: visit.flatMap((x) => x.items.map((i) => i.serviceId)), visit: b.id, step: "/book/time" });
    return forward("/book/time");
  }
  resetDraft({ ...draftFromBooking(b, salon, "reschedule"), reschedule: b.id, step: "/book/time" });
  forward("/book/time");
}

export function startRebook(visit: BookingDto[], salon: SalonDto): void {
  const each = visit.map((b) => draftFromBooking(b, salon, "rebook"));
  const d = { services: each.flatMap((x) => x.services), master: each.length === 1 ? (each[0]?.master ?? "any") : "any" };
  if (d.services.length === 0) {
    resetDraft();
    forward("/book/services");
    return;
  }
  resetDraft({ ...d, step: "/book/time" });
  forward("/book/time");
}

function MasterFace({ b, salon, size }: { b: BookingDto; salon: SalonDto; size: number }) {
  return <MasterAvatar salon={salon} id={b.masterId} name={b.masterName} size={size} />;
}

interface UpcomingProps {
  /** One booking, or all bookings of a visit to several masters. */
  visit: BookingDto[];
  salon: SalonDto;
  open: boolean;
  onOpen: () => void;
  onMove: () => void;
  onCancel: () => void;
}

function UpcomingCard({ visit, salon, open, onOpen, onMove, onCancel }: UpcomingProps) {
  const t = useT();
  const lang = t.lang;
  const route = mapsUrl(salon);
  const tz = salon.timezone;
  const b = visit[0] as BookingDto;
  const several = days(visit, tz).length;
  const { startAt, endAt } = span(visit);
  const head = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`tnum block font-bold tracking-[-0.02em] ${open ? "text-[24px] leading-7" : "text-[20px] leading-6"} first-letter:uppercase`}>
          {several > 1 ? t("s.visit.days", { n: several }) : `${dayWord(startAt, tz, lang)}, ${timeRange(startAt, endAt, tz, lang)}`}
        </span>
        {open || b.status !== "confirmed" ? <StatusBadge status={b.status} /> : <Chevron />}
      </div>
      {visit.length === 1 ? (
        <InfoRow left={<MasterFace b={b} salon={salon} size={open ? 50 : 44} />} value={bookingServices(b, lang)} note={`${b.masterName} · ${duration((b.endAt - b.startAt) / 60_000, lang)} · ${price(b.totalMinor, lang)}`} />
      ) : (
        <div className="-my-2.5 divide-y divide-border">
          {visit.map((x) => (
            <VisitPartRow
              key={x.id}
              avatar={<MasterFace b={x} salon={salon} size={open ? 48 : 40} />}
              startAt={x.startAt}
              endAt={x.endAt}
              tz={tz}
              withDate={several > 1}
              services={bookingServices(x, lang)}
              note={`${x.masterName} · ${price(x.totalMinor, lang)}`}
            />
          ))}
        </div>
      )}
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
        {visit.some(canMove) && (
          <Button variant="soft" className="min-w-0 flex-1 !px-2" icon={<CalendarSync size={18} aria-hidden="true" />} onClick={onMove}>
            {t("s.my.reschedule")}
          </Button>
        )}
      </div>
      <Button variant="plain" block className="-mt-2" onClick={onCancel}>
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
        <Button variant="soft" className="min-w-0 flex-1" onClick={() => startRebook([b], salon)}>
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
  /** What is about to be cancelled: one booking, or the whole visit. */
  const [asking, setAsking] = useState<BookingDto[] | null>(null);
  /** A visit to several masters: first — all of it or one service? */
  const [choosing, setChoosing] = useState<{ visit: BookingDto[]; what: "cancel" | "move" } | null>(null);
  /** Opened card; null — the unpaid one or the nearest. */
  const [openId, setOpenId] = useState<string | null>(null);

  const s = salon.data;
  const error = salon.error ?? list.error;
  const last = past.data?.find((b) => b.status === "completed");
  const visits = groupVisits(list.data ?? []);
  // The one waiting for its payment comes first: its time is held for a few minutes only.
  const shown = visits.find((v) => v.some((b) => b.id === openId)) ?? visits.find((v) => v[0]?.status === "pending_payment") ?? visits[0];

  const move = (visit: BookingDto[]) => s && (visit.length > 1 ? setChoosing({ visit, what: "move" }) : startReschedule(visit, s));
  // One invoice for the whole visit: until it is paid, it can only be given up as a whole.
  const askCancel = (visit: BookingDto[]) => (visit.length > 1 && visit[0]?.status !== "pending_payment" ? setChoosing({ visit, what: "cancel" }) : setAsking(visit));
  const choose = (picked: BookingDto[]) => {
    const what = choosing?.what;
    setChoosing(null);
    if (what === "move" && s) startReschedule(picked, s);
    else setAsking(picked);
  };

  const confirmCancel = () => {
    const b = asking?.[0];
    if (!asking || !b) return;
    setAsking(null);
    haptic.medium();
    cancel.mutate({ id: b.id, whole: asking.length > 1 }, {
      onSuccess: (r) => toast("success", r.refundMinor > 0 ? t("t.cancelled.refund", { prepay: price(r.refundMinor, lang) }) : t("t.cancelled")),
    });
  };

  // An unpaid booking is never cancelled «late» (decision 78).
  const lateOnes = (asking ?? []).filter((b) => !beforeDeadline(b) && b.status !== "pending_payment");
  const late = lateOnes.length > 0;
  const paid = (rows: readonly BookingDto[]) => rows.reduce((sum, b) => sum + paidDeposit(b), 0);
  const deposit = paid(lateOnes);
  const refund = paid(asking ?? []) - deposit;
  const first = asking?.[0];
  /** One service of a prepaid visit: the rest of the deposit stays with the others. */
  const kept = first ? paid((visits.find((v) => v.includes(first)) ?? []).filter((b) => !asking?.includes(b))) : 0;
  const n = s?.rules.cancelDeadlineH ?? 0;
  const cancelText = !asking || !first || !s
    ? ""
    : late
      ? deposit > 0
        ? t("d.cancel.late", { N: n, prepay: price(deposit, lang) })
        : t("d.cancel.late.free", { N: n })
      : asking.length > 1
        ? t("d.visit.cancel", { when: visitWhen(asking, s.timezone, lang) })
        : t("d.cancel.text", { date: dateShort(first.startAt, s.timezone, lang), time: time(first.startAt, s.timezone, lang) });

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
          visits.map((v) => (
            <UpcomingCard
              key={v[0]?.id}
              visit={v}
              salon={s}
              open={v === shown}
              onOpen={() => {
                haptic.select();
                setOpenId(v[0]?.id ?? null);
              }}
              onMove={() => move(v)}
              onCancel={() => askCancel(v)}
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
            <button type="button" onClick={() => startRebook([last], s)} className="pressable t-callout h-11 shrink-0 rounded-md bg-surface px-3.5 font-bold text-accent">
              {t("s.my.again")}
            </button>
          </div>
        )}
      </div>

      <BottomSheet open={asking !== null} onClose={() => setAsking(null)} title={cancelText}>
        {asking && s && (
          <div className="flex flex-col gap-2.5">
            <Card className="flex flex-col gap-3 p-4">
              {asking.map((b) => (
                <InfoRow key={b.id} left={<MasterFace b={b} salon={s} size={46} />} value={bookingServices(b, lang)} note={`${b.masterName} · ${price(b.totalMinor, lang)}`} />
              ))}
            </Card>
            {refund > 0 && <p className="t-footnote px-2 text-text-muted">{kept > 0 ? t("d.visit.refund", { prepay: price(refund, lang), rest: price(kept, lang) }) : t("d.cancel.refund", { prepay: price(refund, lang) })}</p>}
            {asking.every(canMove) && (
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

      <BottomSheet open={choosing !== null} onClose={() => setChoosing(null)} title={t(choosing?.what === "move" ? "d.visit.what.move" : "d.visit.what.cancel")}>
        {choosing && s && (
          <Card className="divide-y divide-border px-4">
            {(choosing.what === "cancel" || choosing.visit.every(canMove)) && (
              <button type="button" onClick={() => choose(choosing.visit)} className="pressable w-full py-3.5">
                <InfoRow
                  left={<IconTile icon={UsersRound} size={46} />}
                  value={t("d.visit.all")}
                  note={`${t.plural("s.home.masters", choosing.visit.length)} · ${price(
                    choosing.visit.reduce((sum, b) => sum + b.totalMinor, 0),
                    lang,
                  )}`}
                  right={<Chevron />}
                />
              </button>
            )}
            {choosing.visit
              .filter((b) => choosing.what === "cancel" || canMove(b))
              .map((b) => (
                <button key={b.id} type="button" onClick={() => choose([b])} className="pressable w-full py-3.5">
                  <InfoRow left={<MasterFace b={b} salon={s} size={46} />} value={bookingServices(b, lang)} note={`${dateShort(b.startAt, s.timezone, lang)}, ${timeRange(b.startAt, b.endAt, s.timezone, lang)}`} right={<Chevron />} />
                </button>
              ))}
          </Card>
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
