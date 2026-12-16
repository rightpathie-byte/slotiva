// S-ADM-SCHEDULE (F-A2): «Увесь день» as a list or a grid, or the week; master filter, «Новий запис». «Назад» leads to
// «Сьогодні» (Today.tsx). One request loads the whole week, so moving between its days is instant.
import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "wouter";
import type { TimeOffDto } from "../../../../shared/types";
import { addDays, localToUtc, utcToLocal } from "../../../../src/core/time";
import { useAdminCard, useAdminWeek, useOpenTime } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { CalendarSheet } from "../../components/CalendarSheet";
import { Card } from "../../components/Card";
import { DateNav, DaySlide, SwipeArea } from "../../components/DateNav";
import { EmptyState } from "../../components/EmptyState";
import { Chevron } from "../../components/InfoRow";
import { MasterFilter } from "../../components/MasterFilter";
import { ScreenError } from "../../components/QueryState";
import { ScheduleGrid } from "../../components/ScheduleGrid";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { toast } from "../../components/Toast";
import { DayVisitRow, NowRow, PastToggle } from "../../components/VisitRow";
import { dateFull, dateRange, dateShort, dateSpan, dayCell, time, timeRange, todayIn } from "../../lib/format";
import { back, forward, jump } from "../../lib/nav";
import { dayBookings, dayStats, weekStart, workSpans } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { BlockTimeSheet, type BlockPreset } from "./BlockTimeSheet";
import { BookingSheet } from "./BookingSheet";
import { presetNewBooking } from "./NewBooking";

type View = "list" | "grid" | "week";
/** Survives a trip to another screen. */
const ui: { view: View; date: string | null; masterId: string | null } = { view: "list", date: null, masterId: null };
/** Demo: after another niche or a reset the chosen master may not exist. */
export function resetScheduleView(): void {
  Object.assign(ui, { view: "list", date: null, masterId: null });
}
/** Set right before opening /admin/day: that day, today by default. The chosen view stays, unless it is the week. */
export function openDay(date: string | null = null): void {
  Object.assign(ui, { date, view: ui.view === "week" ? "list" : ui.view });
}

export function Schedule() {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const { id: linked } = useParams<{ id?: string }>();
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz, now);

  const [, rerender] = useState(0);
  const set = (patch: Partial<typeof ui>) => {
    Object.assign(ui, patch);
    rerender((n) => n + 1);
  };
  const date = ui.date ?? today;
  const { view, masterId } = ui;
  const monday = weekStart(date);

  const week = useAdminWeek(salon.data ? monday : null);
  const [openId, setOpenId] = useState<string | null>(linked ?? null);
  const [blocking, setBlocking] = useState<BlockPreset | null>(null);
  const [off, setOff] = useState<TimeOffDto | null>(null);
  const [calendar, setCalendar] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const openTime = useOpenTime();

  // A booking opened from the bot: show its day behind the card.
  const linkedCard = useAdminCard(linked ?? null);
  const linkedAt = linkedCard.data?.booking.startAt;
  useEffect(() => {
    if (linkedAt && salon.data) set({ date: utcToLocal(linkedAt, tz).date });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedAt, salon.data]);

  const s = week.data;
  const masters = s?.masters.filter((m) => m.visible) ?? [];
  const shown = masters.filter((m) => !masterId || m.id === masterId);
  const ids = shown.map((m) => m.id);
  const nameOf = (id: string) => s?.masters.find((m) => m.id === id)?.name ?? "";

  const move = (dir: -1 | 1) => set({ date: addDays(date, view === "week" ? dir * 7 : dir) });
  const newBooking = (preset: { masterId?: string; startAt?: number } = {}) => {
    presetNewBooking({ from: "/admin/day", date, masterId: preset.masterId ?? masterId ?? undefined, startAt: preset.startAt });
    forward("/admin/new");
  };
  const onFree = (mid: string, startAt: number) => {
    if (!s || startAt < now - 15 * 60_000) return;
    if (!workSpans(s, mid, date, tz).some(([a, b]) => startAt >= a && startAt < b)) return toast("info", t("e.out_of_hours", { master: nameOf(mid) }));
    newBooking({ masterId: mid, startAt });
  };

  const isToday = date === today;
  const todayShown = view === "week" ? monday === weekStart(today) : isToday;

  const error = salon.error ?? week.error;
  return (
    <Screen onBack={() => back("/admin")}>
      <SwipeArea onMove={move} className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <DateNav
          title={t(view === "week" ? "adm.view.week" : "adm.day.title")}
          subtitle={view === "week" ? dateSpan(monday, addDays(monday, 6), lang) : dateFull(localToUtc(date, 720, tz), tz, lang)}
          onPick={() => setCalendar(true)}
          onMove={move}
          onToday={todayShown ? null : () => set({ date: today })}
        />
        <Segmented<View>
          value={view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: "list", label: t("adm.view.agenda") },
            { value: "grid", label: t("adm.view.grid") },
            { value: "week", label: t("adm.view.week") },
          ]}
        />
        {error ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !s ? (
          <>
            <Skeleton className="h-12" />
            <Skeleton className="h-96" />
          </>
        ) : (
          <>
            {masters.length > 1 && <MasterFilter masters={masters} value={masterId} onChange={(id) => set({ masterId: id })} />}
            <DaySlide date={view === "week" ? monday : date}>
              {view === "list" && listRows()}
              {view === "grid" && (
                <ScheduleGrid
                  s={s}
                  masters={shown}
                  date={date}
                  tz={tz}
                  now={now}
                  onOpen={(b) => setOpenId(b.id)}
                  onFree={onFree}
                  onLongPress={(mid, startAt) => setBlocking({ masterId: mid, startAt })}
                  onTimeOff={setOff}
                />
              )}
              {view === "week" && weekRows()}
            </DaySlide>
          </>
        )}
      </SwipeArea>

      <BookingSheet
        id={openId}
        masters={s?.masters ?? []}
        tz={tz}
        onClose={() => {
          setOpenId(null);
          if (linked) jump("/admin/day", { replace: true });
        }}
      />
      <BlockTimeSheet preset={blocking} masters={masters} tz={tz} onClose={() => setBlocking(null)} />
      <BottomSheet open={off !== null} onClose={() => setOff(null)} title={t("adm.block.closed")}>
        {off && (
          <div className="flex flex-col gap-4">
            <p className="t-body px-2">
              {nameOf(off.masterId)} · <span className="tnum">{`${dateShort(off.startAt, tz, lang)} · ${timeRange(off.startAt, off.endAt, tz, lang)}`}</span>
              {off.note ? ` · ${off.note}` : ""}
            </p>
            <Button size="lg" block loading={openTime.isPending} onClick={() => openTime.mutate(off, { onSuccess: () => setOff(null) })}>
              {t("adm.block.open")}
            </Button>
          </div>
        )}
      </BottomSheet>
      <CalendarSheet open={calendar} onClose={() => setCalendar(false)} selected={date} today={today} onSelect={(d) => set({ date: d })} />
      <TabBar kind="admin" action={{ label: t("adm.new"), icon: Plus, onClick: () => newBooking() }} />
    </Screen>
  );

  // Plain render helpers (called, not mounted as components): they share the values above.
  function listRows() {
    if (!s) return null;
    const list = dayBookings(s.bookings, date, tz).filter((b) => ids.includes(b.masterId));
    if (list.length === 0) return <EmptyState icon={CalendarDays} text={t("adm.day.empty")} />;
    const past = isToday ? list.filter((b) => b.endAt <= now) : [];
    const rest = isToday ? list.filter((b) => b.endAt > now) : list;
    const row = (b: (typeof list)[number]) => {
      const i = s.masters.findIndex((m) => m.id === b.masterId);
      return <DayVisitRow key={b.id} b={b} tz={tz} past={b.endAt <= now} avatar={<Avatar name={nameOf(b.masterId)} photo={s.masters[i]?.photo ?? null} size={42} index={i} />} onOpen={() => setOpenId(b.id)} />;
    };
    // The «now» line goes before the first visit that has not started yet.
    const nowAt = rest.findIndex((b) => b.startAt > now);
    const started = nowAt < 0 ? rest : rest.slice(0, nowAt);
    const coming = nowAt < 0 ? [] : rest.slice(nowAt);
    return (
      <Card className="px-4 py-1">
        {past.length > 0 && <PastToggle count={past.length} open={pastOpen} onToggle={() => setPastOpen(!pastOpen)} />}
        {past.length > 0 && pastOpen && <div className="divide-y divide-border border-t border-border">{past.map(row)}</div>}
        {started.length > 0 && <div className={`divide-y divide-border ${past.length > 0 ? "border-t border-border" : ""}`}>{started.map(row)}</div>}
        {isToday && <NowRow at={time(now, tz, lang)} />}
        {coming.length > 0 && <div className="divide-y divide-border">{coming.map(row)}</div>}
      </Card>
    );
  }

  function weekRows() {
    if (!s) return null;
    return (
      <Card className="divide-y divide-border px-4">
        {dateRange(monday, 7).map((d) => {
          const st = dayStats(s, ids, d, tz);
          const on = d === today;
          const cell = dayCell(d, lang);
          const closed = st.count === 0 && ids.every((id) => workSpans(s, id, d, tz).length === 0);
          return (
            <button key={d} type="button" onClick={() => set({ date: d, view: "list" })} className="pressable flex min-h-[76px] w-full items-center gap-3.5 text-left">
              <span className={`flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center rounded-[18px] ${on ? "bg-accent text-on-accent" : "bg-fill"}`}>
                <span className="t-micro">{cell.weekday}</span>
                <span className="t-headline tnum">{cell.day}</span>
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-2">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="t-callout tnum font-semibold">{t.plural("adm.count", st.count)}</span>
                  <span className="t-footnote tnum text-text-muted">{closed ? t("adm.off_day") : t("adm.busy", { pct: st.loadPct })}</span>
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-fill">
                  <span className={`block h-full rounded-full ${on ? "bg-accent" : "bg-tint-strong"}`} style={{ width: `${st.loadPct}%` }} />
                </span>
              </span>
              <Chevron />
            </button>
          );
        })}
      </Card>
    );
  }
}
