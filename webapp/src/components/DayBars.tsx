// Days as bars (05-design §6): the taller the bar, the more free time; «немає» on a day without it.
import { useT } from "../texts";

export interface DayItem {
  date: string;
  weekday: string;
  day: number;
  /** Free start times on the day; null while loading. */
  free: number | null;
}

/** 0 — none, 1…3 — a little, some, a lot, relative to the freest day. */
export function freeLevel(free: number | null, max: number): number {
  return free ? Math.max(1, Math.ceil((free / Math.max(1, max)) * 3)) : 0;
}

export function DayBars({ days, max, selected, onSelect }: { days: DayItem[]; max: number; selected: string | null; onSelect: (date: string) => void }) {
  const t = useT();
  return (
    <div className="flex gap-1">
      {days.map((d) => {
        const on = d.date === selected;
        return (
          <button
            key={d.date}
            type="button"
            disabled={!d.free}
            aria-pressed={on}
            onClick={() => onSelect(d.date)}
            className={`flex h-[112px] min-w-0 flex-1 flex-col items-center justify-end gap-1 text-[13px] leading-4 ${on ? "font-semibold text-text" : "text-text-muted"}`}
          >
            {d.free === null ? (
              <span className="skeleton h-8 w-[30px] rounded-[5px]" />
            ) : d.free > 0 ? (
              <span className={`w-[30px] rounded-[5px] transition-colors duration-150 ${on ? "bg-accent" : "bg-tint-strong"}`} style={{ height: Math.round(10 + (42 * d.free) / Math.max(1, max)) }} />
            ) : (
              <span className="t-micro">{t("s.time.none")}</span>
            )}
            <span className={`tnum text-[18px] leading-5 ${d.free ? "font-bold text-text" : ""}`}>{d.day}</span>
            {d.weekday}
          </button>
        );
      })}
    </div>
  );
}
