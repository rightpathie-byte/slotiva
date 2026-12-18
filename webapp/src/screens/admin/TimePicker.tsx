// Date and time for the admin (S-ADM-NEW, move a booking): the master's working day on a 15-minute scale.
// Busy times are grey but answer a tap with whose booking is there. The days open by «Інший день».
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { AdminMasterDto } from "../../../../shared/types";
import { addDays, diffDays } from "../../../../src/core/time";
import { useAdminWeek } from "../../api/admin";
import { DayStrip } from "../../components/DayStrip";
import { RoundButton } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { SlotsSkeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { dateRange, dateShortOf, dayCell, monthTitle, time, timeRange, todayIn } from "../../lib/format";
import { timeOptions, weekStart } from "../../lib/schedule";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";

interface Props {
  master: AdminMasterDto;
  tz: string;
  durationMin: number;
  ignoreId?: string;
  /** The client's time with other masters in the same visit. */
  taken?: readonly { startAt: number; endAt: number }[];
  date: string;
  onDate: (date: string) => void;
  value: number | null;
  onPick: (startAt: number) => void;
}

export function TimePicker({ master, tz, durationMin, ignoreId, taken = [], date, onDate, value, onPick }: Props) {
  const t = useT();
  const now = useNow();
  const today = todayIn(tz, now);
  const [start, setStart] = useState(() => (diffDays(today, date) < 7 ? today : date));
  const week = useAdminWeek(weekStart(date));
  const options = week.data ? timeOptions(week.data, { masterId: master.id, date, tz, durationMin, ignoreId }, now) : null;

  const withOther = (startAt: number) => taken.some((x) => startAt < x.endAt && startAt + durationMin * 60_000 > x.startAt);
  const full = !!options?.every((o) => o.busy !== null || withOther(o.startAt));

  const shift = (n: -7 | 7) => setStart((d) => (diffDays(today, addDays(d, n)) < 0 ? today : addDays(d, n)));
  const [choosing, setChoosing] = useState(false);
  const rel = diffDays(today, date);
  const title = rel === 0 || rel === 1 ? `${t(rel === 0 ? "rel.today" : "rel.tomorrow")}, ${dateShortOf(date, t.lang)}` : dateShortOf(date, t.lang);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="t-headline first-letter:uppercase">{title}</h2>
        {!choosing && (
          <button type="button" onClick={() => setChoosing(true)} className="t-callout -my-2.5 min-h-11 shrink-0 font-semibold text-accent">
            {t("adm.new.other_day")}
          </button>
        )}
      </div>
      {choosing && (
        <>
          <div className="flex items-center gap-1.5">
            <span className="t-callout flex-1 font-semibold text-text-muted">{monthTitle(start, t.lang)}</span>
            <RoundButton icon={ChevronLeft} label={t("adm.prev")} disabled={start === today} onClick={() => shift(-7)} />
            <RoundButton icon={ChevronRight} label={t("adm.next_day")} onClick={() => shift(7)} />
          </div>
          <DayStrip selected={date} onSelect={onDate} days={dateRange(start, 7).map((d) => ({ date: d, ...dayCell(d, t.lang), disabled: false, today: d === today }))} />
        </>
      )}
      {week.error && !week.data ? (
        <ScreenError error={week.error} onRetry={() => week.refetch()} />
      ) : !options ? (
        <SlotsSkeleton />
      ) : (
        <>
        {full && <p className="t-callout py-1 text-center text-text-muted">{t("adm.new.day_off")}</p>}
        <div className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-3">
          {options.map((o) => {
            const on = o.startAt === value;
            const elsewhere = withOther(o.startAt);
            const off = elsewhere || o.busy !== null;
            return (
              <button
                key={o.startAt}
                type="button"
                aria-pressed={on}
                aria-disabled={off}
                onClick={() =>
                  elsewhere ? toast("info", t("adm.new.elsewhere")) : o.busy ? toast("info", t("e.overlap", { client: o.busy.clientName, time_range: timeRange(o.busy.startAt, o.busy.endAt, tz, t.lang) })) : onPick(o.startAt)
                }
                className={`pressable tnum h-[46px] rounded-[15px] t-callout font-semibold ${
                  on ? "bg-accent text-on-accent" : off ? "text-text-muted line-through" : "bg-fill text-text"
                }`}
              >
                {time(o.startAt, tz, t.lang)}
              </button>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}
