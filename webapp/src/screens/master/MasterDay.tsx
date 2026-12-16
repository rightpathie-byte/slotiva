// S-MASTER-DAY (M-01, M-02): the master's own bookings by day or week, call, «Прийшов / Не прийшов» once started.
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { addDays, diffDays } from "../../../../src/core/time";
import { useBookingAction, useMasterWeek } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { AgendaItem, NowLine } from "../../components/AgendaItem";
import { DateNav, DaySlide, SwipeArea } from "../../components/DateNav";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { dateRange, dateShortOf, todayIn } from "../../lib/format";
import { back } from "../../lib/nav";
import { dayBookings, weekStart } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { AttendanceButtons, CallLink } from "../admin/BookingSheet";

type View = "day" | "week";

export function MasterDay() {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz, now);
  const [view, setView] = useState<View>("day");
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const monday = weekStart(date);
  const week = useMasterWeek(salon.data ? monday : null);
  const action = useBookingAction("master");

  const move = (dir: -1 | 1) => setPicked(addDays(date, view === "week" ? dir * 7 : dir));
  const rel = diffDays(today, date);
  const subtitle =
    view === "week"
      ? `${dateShortOf(monday, lang)} – ${dateShortOf(addDays(monday, 6), lang)}`
      : rel === 0
        ? `${t("rel.today")}, ${dateShortOf(date, lang)}`
        : rel === 1
          ? `${t("rel.tomorrow")}, ${dateShortOf(date, lang)}`
          : dateShortOf(date, lang);
  const error = salon.error ?? week.error;

  const rows = (d: string) => {
    const list = dayBookings(week.data?.bookings ?? [], d, tz);
    const nowAt = d === today ? list.findIndex((b) => b.startAt > now) : -1;
    const items = list.map((b, i) => (
      <div key={b.id} className="flex flex-col gap-2.5">
        {i === nowAt && <NowLine />}
        <AgendaItem
          b={b}
          tz={tz}
          past={b.endAt <= now && b.status !== "confirmed"}
          footer={
            b.startAt <= now ? (
              <AttendanceButtons
                status={b.status}
                busy={action.isPending && action.variables?.id === b.id ? action.variables.action : null}
                onMark={(a) => action.mutate({ id: b.id, action: a, version: b.version })}
              />
            ) : b.clientPhone ? (
              <div className="flex">
                <CallLink phone={b.clientPhone} />
              </div>
            ) : undefined
          }
        />
      </div>
    ));
    // The day's last visit has started: the line closes the list.
    return d === today && nowAt < 0 && list.length > 0 ? [...items, <NowLine key="now" />] : items;
  };

  const days = view === "week" ? dateRange(monday, 7).filter((d) => dayBookings(week.data?.bookings ?? [], d, tz).length > 0) : [date];
  const empty = days.every((d) => dayBookings(week.data?.bookings ?? [], d, tz).length === 0);
  const todayShown = view === "week" ? monday === weekStart(today) : rel === 0;
  return (
    <Screen switcher onBack={() => back("/profile")}>
      <SwipeArea onMove={move} className="flex flex-col gap-4 px-4 pb-8 pt-4">
        <DateNav title={t("m.title")} subtitle={subtitle} onMove={move} onToday={todayShown ? null : () => setPicked(null)} />
        <Segmented<View>
          value={view}
          onChange={setView}
          options={[
            { value: "day", label: t("m.day") },
            { value: "week", label: t("m.week") },
          ]}
        />
        {error ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !week.data ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
          </div>
        ) : (
          <DaySlide date={view === "week" ? monday : date}>
            {empty ? (
              <EmptyState icon={CalendarDays} text={t(view === "day" && rel === 0 ? "m.empty.today" : "adm.day.empty")} />
            ) : (
              <div className="flex flex-col gap-5">
                {days.map((d) => (
                  <section key={d} className="flex flex-col gap-2.5">
                    {view === "week" && <h2 className="t-headline">{dateShortOf(d, lang)}</h2>}
                    {rows(d)}
                  </section>
                ))}
              </div>
            )}
          </DaySlide>
        )}
      </SwipeArea>
    </Screen>
  );
}
