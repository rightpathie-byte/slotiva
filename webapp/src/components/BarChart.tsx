// Bookings per day (05-design §6, artboard C-Admin): past — quiet, today — accent, days to come — hatched.
// A tap on a column names the day and its number above the chart.
import { useState } from "react";
import type { Lang } from "../../../shared/types";
import { dateShortOf, dayCell } from "../lib/format";
import { captionedDay } from "../lib/stats";
import { haptic } from "../lib/telegram";

interface Props {
  days: { date: string; count: number }[];
  today: string;
  lang: Lang;
  title: string;
  /** «5 записів» */
  countLabel: (n: number) => string;
}

const HEIGHT = 110;

export function BarChart({ days, today, lang, title, countLabel }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(1, ...days.map((d) => d.count));
  const week = days.length <= 7;
  const chosen = days.find((d) => d.date === picked);
  const total = days.reduce((n, d) => n + d.count, 0);
  const grid = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const gap = week ? "gap-2.5" : days.length <= 31 ? "gap-[3px]" : "gap-0.5";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-callout font-bold">{title}</h2>
        <span className="t-footnote tnum text-text-muted" aria-live="polite">
          {chosen ? `${dateShortOf(chosen.date, lang)} · ${countLabel(chosen.count)}` : countLabel(total)}
        </span>
      </div>
      <div className={`grid items-end ${gap}`} style={grid}>
        {days.map((d) => {
          const tone = d.date === picked || (!chosen && d.date === today) ? "bg-accent" : d.date > today ? "hatched" : "bg-border-dashed";
          return (
            <button
              key={d.date}
              type="button"
              aria-label={`${dateShortOf(d.date, lang)}: ${countLabel(d.count)}`}
              aria-pressed={d.date === picked}
              onClick={() => {
                haptic.select();
                setPicked(d.date === picked ? null : d.date);
              }}
              className="flex flex-col justify-end gap-1"
              style={{ height: HEIGHT + (week ? 18 : 0) }}
            >
              {week && <span className="t-micro tnum text-center text-text-muted">{d.count || ""}</span>}
              <span
                className={`block w-full transition-[height] duration-200 ${week ? "rounded-[6px]" : "rounded-[3px]"} ${d.count === 0 ? "bg-surface-soft" : tone}`}
                style={{ height: d.count === 0 ? 4 : Math.max(8, Math.round((d.count / max) * HEIGHT)) }}
              />
            </button>
          );
        })}
      </div>
      <div className={`t-micro grid text-center text-text-muted ${gap}`} style={grid} aria-hidden="true">
        {days.map((d, i) => {
          const cell = dayCell(d.date, lang);
          return (
            <span key={d.date} className={`whitespace-nowrap ${d.date === today ? "font-bold text-text" : ""}`}>
              {captionedDay(i, days.length) ? (week ? cell.weekday : cell.day) : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** A labelled share: «Оксана 94%» over a thin bar. */
export function ShareBar({ label, pct, note }: { label: string; pct: number; note?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="t-footnote flex justify-between gap-3">
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
        <span className="tnum shrink-0 font-bold">
          {note && <span className="font-normal text-text-muted">{note} · </span>}
          {pct}%
        </span>
      </span>
      <span className="block h-1.5 overflow-hidden rounded-full bg-surface-soft">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
