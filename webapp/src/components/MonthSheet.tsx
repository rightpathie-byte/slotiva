// «Увесь місяць» (05-design §6): one month at a time, a line under the day = how much free time it has.
// A tap only marks the day; «Показати …» closes the sheet and opens it.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { weekday } from "../../../src/core/time";
import { WEEKDAY_SHORT } from "../../../src/texts/formats";
import { dateRange, dateShortOf, monthTitle } from "../lib/format";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import { Card } from "./Card";
import { freeLevel, type DayItem } from "./DayBars";
import { RoundButton } from "./InfoRow";

interface Props {
  open: boolean;
  onClose: () => void;
  /** The booking horizon, day by day. */
  days: DayItem[];
  max: number;
  selected: string | null;
  onSelect: (date: string) => void;
}

const LINE = ["w-0", "w-1.5", "w-3", "w-[18px]"];

export function MonthSheet({ open, onClose, days, max, selected, onSelect }: Props) {
  const t = useT();
  const lang = t.lang;
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))];
  const [picked, setPicked] = useState(selected);
  const [month, setMonth] = useState(0);
  useEffect(() => {
    if (!open) return;
    setPicked(selected);
    setMonth(Math.max(0, months.indexOf((selected ?? days[0]?.date ?? "").slice(0, 7))));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const key = months[month] ?? months[0];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const first = `${key}-01`;
  const size = key ? new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)), 0)).getUTCDate() : 0;
  const move = (dir: 1 | -1) => {
    haptic.select();
    setMonth(month + dir);
  };
  return (
    <BottomSheet open={open} onClose={onClose}>
      {key && (
        <div className="flex flex-col gap-2.5">
          <Card className="px-3 py-4">
            <div className="mb-2 flex items-center gap-1.5 pl-1">
              <h2 className="t-title flex-1">
                {monthTitle(first, lang)} {key.slice(0, 4)}
              </h2>
              <RoundButton icon={ChevronLeft} label={t("s.time.month.prev")} disabled={month === 0} onClick={() => move(-1)} />
              <RoundButton icon={ChevronRight} label={t("s.time.month.next")} disabled={month >= months.length - 1} onClick={() => move(1)} />
            </div>
            <div className="grid grid-cols-7 gap-[3px] text-center">
              {WEEKDAY_SHORT[lang].map((w) => (
                <span key={w} className="text-[13px] leading-6 text-text-muted">
                  {w}
                </span>
              ))}
              {Array.from({ length: weekday(first) }, (_, i) => (
                <span key={`pad-${i}`} />
              ))}
              {dateRange(first, size).map((date) => {
                const d = byDate.get(date);
                const level = freeLevel(d?.free ?? null, max);
                const on = date === picked;
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={level === 0}
                    aria-pressed={on}
                    onClick={() => {
                      haptic.select();
                      setPicked(date);
                    }}
                    className={`t-body tnum flex h-[50px] flex-col items-center justify-center gap-1 rounded-[15px] ${on && level ? "bg-accent font-bold text-on-accent" : level ? "bg-fill font-bold" : "text-text-muted opacity-70"}`}
                  >
                    {Number(date.slice(8))}
                    <span className={`h-1 rounded-full ${LINE[level]} ${on ? "bg-on-accent" : "bg-accent"}`} />
                  </button>
                );
              })}
            </div>
            <p className="t-footnote mt-3 px-1 text-text-muted">{t("s.time.month.hint")}</p>
          </Card>
          <Button
            size="lg"
            block
            disabled={!picked}
            onClick={() => {
              if (picked) onSelect(picked);
              onClose();
            }}
          >
            {picked ? t("s.time.show", { date: dateShortOf(picked, lang) }) : t("s.time.month")}
          </Button>
        </div>
      )}
    </BottomSheet>
  );
}
