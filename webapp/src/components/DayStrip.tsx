// 7 days in a row (05-design §6, artboard B): weekday above a 42 px circle.
// States: default, selected (accent circle that "moves" — layout animation 200 ms), today (dot), disabled (struck out).
import { motion } from "motion/react";

export interface DayItem {
  date: string;
  weekday: string;
  day: number;
  disabled: boolean;
  today: boolean;
}

interface Props {
  days: DayItem[];
  selected: string | null;
  onSelect: (date: string) => void;
  loading?: boolean;
}

export function DayStrip({ days, selected, onSelect, loading }: Props) {
  return (
    <div className="flex justify-between">
      {days.map((d) => {
        const isSel = d.date === selected;
        return (
          <button
            key={d.date}
            type="button"
            disabled={d.disabled || loading}
            onClick={() => onSelect(d.date)}
            className="flex w-[46px] flex-col items-center gap-1.5 disabled:cursor-default"
            aria-pressed={isSel}
          >
            <span className={`text-[12px] leading-4 ${isSel ? "font-bold text-accent" : d.disabled ? "text-text-muted opacity-60" : "text-text-muted"}`}>{d.weekday}</span>
            <span className="relative flex h-[42px] w-[42px] items-center justify-center">
              {isSel && (
                <motion.span layoutId="day-selected" transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }} className="absolute inset-0 rounded-full bg-accent shadow-glow" />
              )}
              {!isSel && !d.disabled && <span className={`absolute inset-0 rounded-full border border-border bg-surface ${loading ? "skeleton border-0" : ""}`} />}
              <span
                className={`relative text-[16px] font-semibold tnum ${isSel ? "font-bold text-on-accent" : d.disabled ? "text-text-muted line-through opacity-60" : "text-text"} ${loading && !isSel ? "opacity-0" : ""}`}
              >
                {d.day}
              </span>
              {d.today && !isSel && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-accent" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
