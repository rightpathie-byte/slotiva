// S-ADM-HOME / S-ADM-SCHEDULE (F-A1, F-A2): the day as an agenda or a grid, or the week; numbers of the day, master
// filter, «Новий запис». One request loads the whole week, so moving between its days is instant.
import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "wouter";
import type { TimeOffDto } from "../../../../shared/types";
import { addDays, diffDays, utcToLocal } from "../../../../src/core/time";
import { useAdminCard, useAdminWeek, useOpenTime } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { AgendaItem, FreeItem, NowLine } from "../../components/AgendaItem";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { DateNav, DaySlide, SwipeArea } from "../../components/DateNav";
import { Dock } from "../../components/Dock";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { ScheduleGrid } from "../../components/ScheduleGrid";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { StatCard } from "../../components/StatCard";
import { TabBar } from "../../components/TabBar";
import { toast } from "../../components/Toast";
import { dateRange, dateShort, dateShortOf, price, time, timeRange, todayIn } from "../../lib/format";
import { back, forward, jump } from "../../lib/nav";
import { agenda, dayStats, holdsTime, weekStart, workSpans } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { BlockTimeSheet, type BlockPreset } from "./BlockTimeSheet";
import { BookingSheet } from "./BookingSheet";
import { presetNewBooking } from "./NewBooking";

type View = "agenda" | "grid" | "week";
/** Survives a trip to another screen. */
const ui: { view: View; date: string | null; masterId: string | null } = { view: "agenda", date: null, masterId: null };
/** Demo: after another niche or a reset the chosen master may not exist. */
export function resetScheduleView(): void {
  Object.assign(ui, { view: "agenda", date: null, masterId: null });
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
    presetNewBooking({ date, masterId: preset.masterId ?? masterId ?? undefined, startAt: preset.startAt });
    forward("/admin/new");
  };
  const onFree = (mid: string, startAt: number) => {
    if (!s || startAt < now - 15 * 60_000) return;
    if (!workSpans(s, mid, date, tz).some(([a, b]) => startAt >= a && startAt < b)) return toast("info", t("e.out_of_hours", { master: nameOf(mid) }));
    newBooking({ masterId: mid, startAt });
  };

  const rel = diffDays(today, date);
  const title = view === "week" ? t("adm.view.week") : rel === 0 ? t("rel.today") : rel === 1 ? t("rel.tomorrow") : dateShortOf(date, lang);
  const subtitle = view === "week" ? `${dateShortOf(monday, lang)} – ${dateShortOf(addDays(monday, 6), lang)}` : rel === 0 || rel === 1 ? dateShortOf(date, lang) : undefined;
  const todayShown = view === "week" ? monday === weekStart(today) : rel === 0;

  const error = salon.error ?? week.error;
  return (
    <Screen onBack={() => back("/")}>
      <SwipeArea onMove={move} className="flex flex-col gap-4 px-4 pb-20 pt-4">
        <DateNav title={title} subtitle={subtitle} onMove={move} onToday={todayShown ? null : () => set({ date: today })} />
        <Segmented<View>
          value={view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: "agenda", label: t("adm.view.agenda") },
            { value: "grid", label: t("adm.view.grid") },
            { value: "week", label: t("adm.view.week") },
          ]}
        />
        {error ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !s ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <>
            {view !== "week" && dayNumbers()}
            {masters.length > 1 && (
              <div className="no-scrollbar -mx-4 -my-3 flex gap-2 overflow-x-auto px-4 py-3">
                {[{ id: null, name: t("adm.all") }, ...masters].map((m) => (
                  <span key={m.id ?? "all"} className="shrink-0">
                    <SlotChip wide label={m.name} selected={masterId === m.id} onClick={() => set({ masterId: m.id })} />
                  </span>
                ))}
              </div>
            )}
            <DaySlide date={view === "week" ? monday : date}>
              {view === "agenda" && agendaRows()}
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

      <Dock>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+var(--safe-bottom))] z-20 px-4 pb-3">
        <Button size="lg" block disabled={!s} className="pointer-events-auto shadow-card" icon={<Plus size={20} aria-hidden="true" />} onClick={() => newBooking()}>
          {t("adm.new")}
        </Button>
      </div>
      </Dock>

      <BookingSheet
        id={openId}
        masters={s?.masters ?? []}
        tz={tz}
        onClose={() => {
          setOpenId(null);
          if (linked) jump("/admin", { replace: true });
        }}
      />
      <BlockTimeSheet preset={blocking} masters={masters} tz={tz} onClose={() => setBlocking(null)} />
      <BottomSheet open={off !== null} onClose={() => setOff(null)} title={t("adm.block.closed")}>
        {off && (
          <div className="flex flex-col gap-4">
            <p className="t-body">
              {nameOf(off.masterId)} · <span className="tnum">{`${dateShort(off.startAt, tz, lang)} · ${timeRange(off.startAt, off.endAt, tz, lang)}`}</span>
              {off.note ? ` · ${off.note}` : ""}
            </p>
            <Button size="lg" block loading={openTime.isPending} onClick={() => openTime.mutate(off, { onSuccess: () => setOff(null) })}>
              {t("adm.block.open")}
            </Button>
          </div>
        )}
      </BottomSheet>
      <TabBar kind="admin" />
    </Screen>
  );

  // Plain render helpers (called, not mounted as components): they share the values above.
  function dayNumbers() {
    if (!s) return null;
    const st = dayStats(s, ids, date, tz);
    const next = rel === 0 ? s.bookings.filter((b) => ids.includes(b.masterId) && b.startAt > now && holdsTime(b) && utcToLocal(b.startAt, tz).date === date).sort((a, b) => a.startAt - b.startAt)[0] : undefined;
    return (
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <StatCard value={String(st.count)} label={t.plural("adm.stat.bookings", st.count)} />
          <StatCard value={price(st.revenueMinor, lang)} label={t("adm.stat.expected")} />
          <StatCard value={`${st.loadPct}%`} label={t("adm.stat.load")} />
        </div>
        {next && <p className="t-callout truncate text-text-muted">{t("adm.next", { time: time(next.startAt, tz, lang), client: next.clientName, master: nameOf(next.masterId) })}</p>}
      </div>
    );
  }

  function agendaRows() {
    if (!s) return null;
    const rows = agenda(s, ids, date, tz, now);
    if (rows.length === 0) return <EmptyState icon={CalendarDays} text={t("adm.day.empty")} />;
    // «Зараз» goes before the first row that has not started yet.
    const nowAt = rel === 0 ? rows.findIndex((r) => r.at > now) : -1;
    const order = new Map(s.masters.map((m, i) => [m.id, i]));
    return (
      <div className="flex flex-col gap-2.5">
        {rows.map((r, i) => {
          const mid = r.kind === "booking" ? r.booking.masterId : r.window.masterId;
          const m = s.masters.find((x) => x.id === mid);
          return (
            <div key={r.kind === "booking" ? r.booking.id : `free-${mid}-${r.at}`} className="flex flex-col gap-2.5">
              {i === nowAt && <NowLine />}
              {r.kind === "booking" ? (
                <AgendaItem
                  b={r.booking}
                  tz={tz}
                  past={r.booking.endAt <= now}
                  masterName={nameOf(mid)}
                  avatar={<Avatar name={nameOf(mid)} photo={m?.photo ?? null} size={40} index={order.get(mid)} />}
                  onOpen={() => setOpenId(r.booking.id)}
                />
              ) : (
                <FreeItem startAt={r.window.startAt} endAt={r.window.endAt} tz={tz} masterName={nameOf(mid)} onBook={() => newBooking({ masterId: mid, startAt: r.window.startAt })} />
              )}
            </div>
          );
        })}
        {rel === 0 && nowAt < 0 && <NowLine />}
      </div>
    );
  }

  function weekRows() {
    if (!s) return null;
    return (
      <div className="flex flex-col gap-2">
        {dateRange(monday, 7).map((d) => {
          const st = dayStats(s, ids, d, tz);
          return (
            <Card key={d} onClick={() => set({ date: d, view: "agenda" })} className="flex flex-col gap-2 px-4 py-3">
              <span className="flex items-center justify-between gap-3">
                <span className={`t-body font-semibold ${d === today ? "text-accent" : ""}`}>{d === today ? `${t("rel.today")} · ${dateShortOf(d, lang)}` : dateShortOf(d, lang)}</span>
                <span className="t-footnote tnum text-text-muted">{`${t.plural("adm.count", st.count)} · ${st.loadPct}%`}</span>
              </span>
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-soft">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${st.loadPct}%` }} />
              </span>
            </Card>
          );
        })}
      </div>
    );
  }
}
