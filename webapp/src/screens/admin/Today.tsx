// S-ADM-HOME (F-A1, decision 105): what needs the admin right now. «Чекають на вас» → «Зараз» → «Далі» → «Вільно».
// The whole day, the grid and the week are one tap away (Schedule.tsx).
import { Bell, CalendarDays, ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import type { AdminBookingDto } from "../../../../shared/types";
import { addDays, localToUtc, MINUTE_MS } from "../../../../src/core/time";
import { useAdminAhead, useAdminWeek } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { CalendarSheet } from "../../components/CalendarSheet";
import { Card } from "../../components/Card";
import { DayArrow, SwipeArea } from "../../components/DateNav";
import { IconTile } from "../../components/IconTile";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { RoleSwitcher } from "../../components/RoleSwitcher";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { MasterVisitRow } from "../../components/VisitRow";
import { dateFull, time, timeRange, todayIn } from "../../lib/format";
import { forward } from "../../lib/nav";
import { needAttention, todayView, weekStart } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { AttentionSheet } from "./AttentionSheet";
import { BookingSheet } from "./BookingSheet";
import { presetNewBooking } from "./NewBooking";
import { openDay } from "../../lib/scheduleView";

/** Visits to come shown here; the rest is in «Увесь день». */
const NEXT = 3;
/** «за 10 хв» instead of the time when it is this close. */
const SOON_MIN = 60;

export function Today() {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz, now);
  const week = useAdminWeek(salon.data ? weekStart(today) : null);
  const ahead = useAdminAhead(today, salon.data?.rules.horizonDays);
  const [openId, setOpenId] = useState<string | null>(null);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const [calendar, setCalendar] = useState(false);

  const s = week.data;
  const error = salon.error ?? week.error;
  const masters = s?.masters.filter((m) => m.visible) ?? [];
  const view = s ? todayView(s, masters.map((m) => m.id), today, tz, now) : null;
  const waiting = needAttention(ahead, now);
  const approve = waiting.some((b) => b.status === "pending_approval");
  const paying = waiting.some((b) => b.status === "pending_payment");
  const waitingNote = [approve ? t("adm.wait.approve") : null, paying ? t("adm.wait.pay") : null].filter(Boolean).join(", ");

  const nameOf = (id: string) => s?.masters.find((m) => m.id === id)?.name ?? "";
  const photo = (id: string, size = 48) => <Avatar name={nameOf(id)} photo={s?.masters.find((m) => m.id === id)?.photo ?? null} size={size} index={s?.masters.findIndex((m) => m.id === id)} />;
  const newBooking = (preset: { masterId?: string; startAt?: number } = {}) => {
    presetNewBooking({ date: today, ...preset });
    forward("/admin/new");
  };
  const toDay = (date?: string) => {
    openDay(date);
    forward("/admin/day");
  };
  const startsIn = (b: AdminBookingDto) => Math.ceil((b.startAt - now) / MINUTE_MS);
  const rows = (list: AdminBookingDto[], right: (b: AdminBookingDto) => { text: string; soon?: boolean }) =>
    list.map((b) => {
      const r = right(b);
      return <MasterVisitRow key={b.id} b={b} masterName={nameOf(b.masterId)} avatar={photo(b.masterId)} right={r.text} soon={r.soon} onOpen={() => setOpenId(b.id)} />;
    });
  const rest = view ? view.next.length - NEXT : 0;

  return (
    <Screen>
      {/* A swipe or an arrow leads to the neighbour day in «Увесь день», where days go on in the same way. */}
      <SwipeArea onMove={(dir) => toDay(addDays(today, dir))} className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <header className="flex items-center justify-between gap-3 pl-2">
          <h1 className="t-display min-w-0 truncate">{t("rel.today")}</h1>
          <RoleSwitcher className="shrink-0" />
        </header>
        <div className="-mt-1 flex items-center gap-2 pl-2">
            <button type="button" aria-label={t("adm.calendar")} onClick={() => setCalendar(true)} className="t-callout flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-text-muted">
              {dateFull(localToUtc(today, 720, tz), tz, lang)}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          <DayArrow dir={-1} onMove={(dir) => toDay(addDays(today, dir))} />
          <DayArrow dir={1} onMove={(dir) => toDay(addDays(today, dir))} />
        </div>

        {error && !view ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !view ? (
          <>
            <Skeleton className="h-40" />
            <Skeleton className="h-52" />
            <Skeleton className="h-28" />
          </>
        ) : (
          <>
            {waiting.length > 0 && (
              <button type="button" onClick={() => setWaitingOpen(true)} className="pressable w-full rounded-lg bg-tint px-4 py-3.5">
                <InfoRow left={<Bell size={24} className="shrink-0 text-tint-accent" aria-hidden="true" />} value={t.plural("adm.wait", waiting.length)} note={capital(waitingNote)} right={<Chevron />} />
              </button>
            )}

            {view.current.length > 0 && (
              <Card className="flex flex-col px-4 pb-2 pt-4">
                <h2 className="t-headline pb-1">{t("adm.now")}</h2>
                {rows(view.current, (b) => ({ text: t("adm.until", { time: time(b.endAt, tz, lang) }) }))}
              </Card>
            )}

            <Card className="flex flex-col px-4 pt-4">
              {view.next.length > 0 ? (
                <>
                  <h2 className="t-headline pb-1">{t("adm.next.title")}</h2>
                  {rows(view.next.slice(0, NEXT), (b) => (startsIn(b) < SOON_MIN ? { text: t("adm.in_min", { n: startsIn(b) }), soon: true } : { text: time(b.startAt, tz, lang) }))}
                </>
              ) : (
                <InfoRow className="pb-3" left={<IconTile icon={CalendarDays} size={42} quiet />} value={t("adm.today.none")} />
              )}
              <button type="button" onClick={() => toDay()} className="mt-1 flex min-h-[54px] items-center justify-between gap-3 border-t border-border text-left text-accent">
                <span className="t-callout font-semibold">{rest > 0 ? t.plural("adm.rest", rest) : t("adm.day.title")}</span>
                <Chevron />
              </button>
            </Card>

            {view.free.length > 0 && (
              <Card className="flex flex-col gap-2.5 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="t-headline">{t("adm.free.title")}</h2>
                  <span className="t-footnote text-text-muted">{t("adm.free.hint")}</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {view.free.map((w) => (
                    <button key={w.masterId} type="button" onClick={() => newBooking({ masterId: w.masterId, startAt: w.startAt })} className="pressable flex min-h-[60px] min-w-0 items-center gap-2 rounded-[18px] bg-fill px-3.5 py-2 text-left">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="t-callout truncate font-bold">{nameOf(w.masterId)}</span>
                        <span className="t-footnote tnum">{w.startAt - now < 15 * MINUTE_MS ? t("adm.until", { time: time(w.endAt, tz, lang) }) : timeRange(w.startAt, w.endAt, tz, lang)}</span>
                      </span>
                      <Plus size={20} className="shrink-0 text-accent" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </Card>
            )}
          </>
        )}
      </SwipeArea>

      <AttentionSheet open={waitingOpen} onClose={() => setWaitingOpen(false)} list={waiting} masters={s?.masters ?? []} tz={tz} />
      <CalendarSheet open={calendar} onClose={() => setCalendar(false)} selected={today} today={today} onSelect={toDay} />
      <BookingSheet id={openId} masters={s?.masters ?? []} tz={tz} onClose={() => setOpenId(null)} />
      <TabBar kind="admin" action={{ label: t("adm.new"), icon: Plus, onClick: () => newBooking() }} />
    </Screen>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
