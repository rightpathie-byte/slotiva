// Date and time for the admin (S-ADM-NEW, move a booking): the master's working day on a 15-minute scale.
// Busy times are grey but answer a tap with whose booking is there.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { AdminMasterDto } from "../../../../shared/types";
import { addDays, diffDays } from "../../../../src/core/time";
import { useAdminWeek } from "../../api/admin";
import { DayStrip } from "../../components/DayStrip";
import { ScreenError } from "../../components/QueryState";
import { SlotsSkeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { dateRange, dayCell, monthTitle, time, timeRange, todayIn } from "../../lib/format";
import { timeOptions, weekStart } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";

interface Props {
  master: AdminMasterDto;
  tz: string;
  durationMin: number;
  ignoreId?: string;
  date: string;
  onDate: (date: string) => void;
  value: number | null;
  onPick: (startAt: number) => void;
}

export function TimePicker({ master, tz, durationMin, ignoreId, date, onDate, value, onPick }: Props) {
  const t = useT();
  const now = useNow();
  const today = todayIn(tz, now);
  const [start, setStart] = useState(() => (diffDays(today, date) < 7 ? today : date));
  const week = useAdminWeek(weekStart(date));
  const options = week.data ? timeOptions(week.data, { masterId: master.id, date, tz, durationMin, ignoreId }, now) : null;

  const shift = (n: -7 | 7) => setStart((d) => (diffDays(today, addDays(d, n)) < 0 ? today : addDays(d, n)));
  const arrow = "flex h-11 w-11 items-center justify-center rounded-full text-accent disabled:opacity-40";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="t-headline">{monthTitle(start, t.lang)}</span>
        <span className="flex">
          <button type="button" aria-label={t("adm.prev")} disabled={start === today} onClick={() => shift(-7)} className={arrow}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button type="button" aria-label={t("adm.next_day")} onClick={() => shift(7)} className={arrow}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </span>
      </div>
      <DayStrip selected={date} onSelect={onDate} days={dateRange(start, 7).map((d) => ({ date: d, ...dayCell(d, t.lang), disabled: false, today: d === today }))} />
      {week.error ? (
        <ScreenError error={week.error} onRetry={() => week.refetch()} />
      ) : !options ? (
        <SlotsSkeleton />
      ) : options.length === 0 ? (
        <p className="t-callout py-4 text-center text-text-muted">{t("adm.new.day_off")}</p>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {options.map((o) => {
            const on = o.startAt === value;
            return (
              <button
                key={o.startAt}
                type="button"
                aria-pressed={on}
                aria-disabled={o.busy !== null}
                onClick={() =>
                  o.busy ? toast("info", t("e.overlap", { client: o.busy.clientName, time_range: timeRange(o.busy.startAt, o.busy.endAt, tz, t.lang) })) : onPick(o.startAt)
                }
                className={`pressable tnum h-11 rounded-full t-callout font-semibold ${
                  on ? "bg-accent text-on-accent shadow-glow" : o.busy ? "bg-surface-soft text-text-muted opacity-60" : "border border-border bg-surface text-text"
                }`}
              >
                {time(o.startAt, tz, t.lang)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
