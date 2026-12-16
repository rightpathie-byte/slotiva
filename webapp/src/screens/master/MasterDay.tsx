// S-MASTER-DAY (M-01): who is in the chair or comes next, with a call; below — the day in the scale of time.
// The second tab (/master/week) is the week in 7 rows. Only the master's own bookings.
import { CalendarDays, Phone } from "lucide-react";
import { useState } from "react";
import type { AdminBookingDto } from "../../../../shared/types";
import { addDays, localToUtc, MINUTE_MS, utcToLocal } from "../../../../src/core/time";
import { useMasterWeek } from "../../api/admin";
import { useMe, useSalon } from "../../api/queries";
import { CalendarSheet } from "../../components/CalendarSheet";
import { Card } from "../../components/Card";
import { DateNav, DaySlide, SwipeArea } from "../../components/DateNav";
import { DayTile } from "../../components/DayTile";
import { DayTimeline } from "../../components/DayTimeline";
import { EmptyState } from "../../components/EmptyState";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { RoleSwitcher } from "../../components/RoleSwitcher";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { PastToggle } from "../../components/VisitRow";
import { dateFull, dateRange, dateSpan, time, timeRange, todayIn } from "../../lib/format";
import { back, jump } from "../../lib/nav";
import { dayBookings, masterFocus, weekStart } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { MasterBookingSheet } from "./MasterBookingSheet";

/** The chosen day is the same on both tabs; null = today. */
const ui: { date: string | null } = { date: null };

export function MasterDay({ view = "day" }: { view?: "day" | "week" }) {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const salon = useSalon();
  const demo = useMe().data?.mode === "demo";
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz, now);
  const [, rerender] = useState(0);
  const setDate = (date: string) => {
    ui.date = date === today ? null : date;
    rerender((n) => n + 1);
  };
  const date = ui.date ?? today;
  const isToday = date === today;
  const monday = weekStart(date);
  const week = useMasterWeek(salon.data ? monday : null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [calendar, setCalendar] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);

  const all = week.data?.bookings ?? [];
  const move = (dir: -1 | 1) => setDate(addDays(date, view === "week" ? dir * 7 : dir));
  const error = salon.error ?? week.error;
  const todayShown = view === "week" ? monday === weekStart(today) : isToday;
  // Another day → today; from today a real master goes back to the profile, in the demo there is the capsule.
  const onBack = !todayShown ? () => setDate(today) : demo ? null : () => back("/profile");

  return (
    <Screen onBack={onBack}>
      <SwipeArea onMove={move} className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <DateNav
          title={t(view === "week" ? "m.title.week" : "m.title")}
          subtitle={view === "week" ? dateSpan(monday, addDays(monday, 6), lang) : dateFull(localToUtc(date, 720, tz), tz, lang)}
          onPick={() => setCalendar(true)}
          onMove={move}
          onToday={todayShown ? null : () => setDate(today)}
          right={demo && view === "day" && isToday ? <RoleSwitcher className="shrink-0" /> : undefined}
        />
        {error && !week.data ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !week.data ? (
          <>
            <Skeleton className="h-28" />
            <Skeleton className="h-96" />
          </>
        ) : (
          <DaySlide date={view === "week" ? monday : date}>{view === "week" ? weekRows() : dayBody()}</DaySlide>
        )}
      </SwipeArea>
      <CalendarSheet open={calendar} onClose={() => setCalendar(false)} selected={date} today={today} onSelect={setDate} />
      <MasterBookingSheet booking={all.find((b) => b.id === openId) ?? null} tz={tz} onClose={() => setOpenId(null)} />
      <TabBar kind="master" />
    </Screen>
  );

  // Plain render helpers (called, not mounted as components): they share the values above.
  function dayBody() {
    const list = dayBookings(all, date, tz);
    if (list.length === 0) return <EmptyState icon={CalendarDays} text={t(isToday ? "m.empty.today" : "adm.day.empty")} />;
    const past = isToday ? list.filter((b) => b.endAt <= now) : [];
    const rest = isToday ? list.filter((b) => b.endAt > now) : list;
    const focus = isToday ? masterFocus(list, now) : null;
    const shown = pastOpen ? list : rest;
    return (
      <div className="flex flex-col gap-2.5">
        {focus && <Focus b={focus} now={now} tz={tz} onOpen={() => setOpenId(focus.id)} />}
        <Card className="px-4 py-1">
          {past.length > 0 && <PastToggle count={past.length} open={pastOpen} onToggle={() => setPastOpen(!pastOpen)} />}
          {rest.length === 0 && <p className="t-callout border-t border-border py-4 font-semibold">{t("adm.today.none")}</p>}
          {shown.length > 0 && (
            <DayTimeline list={shown} tz={tz} nowMin={isToday ? utcToLocal(now, tz).minute : null} now={now} activeId={focus?.id ?? null} onOpen={(b) => setOpenId(b.id)} />
          )}
        </Card>
      </div>
    );
  }

  function weekRows() {
    return (
      <Card className="divide-y divide-border px-4">
        {dateRange(monday, 7).map((d) => {
          const list = dayBookings(all, d, tz);
          const [first, last] = [list[0], list.reduce((n, b) => Math.max(n, b.endAt), 0)];
          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                setDate(d);
                jump("/master");
              }}
              className="pressable block min-h-[72px] w-full py-2.5"
            >
              <InfoRow
                left={<DayTile date={d} on={d === today} />}
                value={first ? t.plural("adm.b.visits", list.length) : <span className="text-text-muted">{t("m.none")}</span>}
                note={first && <span className="tnum">{timeRange(first.startAt, last, tz, lang)}</span>}
                right={<Chevron />}
              />
            </button>
          );
        })}
      </Card>
    );
  }
}

/** «Далі, за 10 хв» or «Зараз у вас, ще 20 хв» with the client and a call. */
function Focus({ b, now, tz, onOpen }: { b: AdminBookingDto; now: number; tz: string; onOpen: () => void }) {
  const t = useT();
  const going = b.startAt <= now;
  const min = Math.ceil(((going ? b.endAt : b.startAt) - now) / MINUTE_MS);
  const services = b.items.map((i) => i.name[t.lang]).join(", ");
  const label = going ? t("m.now", { n: min }) : min < 60 ? t("m.next", { n: min }) : t("m.next_at", { time: time(b.startAt, tz, t.lang) });
  const when = going ? t("adm.until", { time: time(b.endAt, tz, t.lang) }) : timeRange(b.startAt, b.endAt, tz, t.lang);
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-tint p-4">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onOpen} className="pressable flex min-w-0 flex-1 flex-col text-left">
          <span className="t-callout tnum font-semibold">{label}</span>
          <span className="t-title [overflow-wrap:anywhere]">{b.clientName}</span>
          <span className="t-callout tnum">{services ? `${services}, ${when}` : when}</span>
        </button>
        {b.clientPhone && (
          <a href={`tel:${b.clientPhone}`} aria-label={t("adm.b.call")} className="pressable flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
            <Phone size={25} aria-hidden="true" />
          </a>
        )}
      </div>
      {going && (
        <span className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.round(((now - b.startAt) / (b.endAt - b.startAt)) * 100))}%` }} />
        </span>
      )}
    </section>
  );
}
