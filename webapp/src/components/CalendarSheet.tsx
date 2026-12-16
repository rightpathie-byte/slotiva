// A plain month calendar for the staff: any day, past ones too. A tap opens the day at once.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { addDays, weekday } from "../../../src/core/time";
import { WEEKDAY_SHORT } from "../../../src/texts/formats";
import { dateRange, monthTitle } from "../lib/format";
import { monthStart } from "../lib/stats";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import { Card } from "./Card";
import { RoundButton } from "./InfoRow";

interface Props {
  open: boolean;
  onClose: () => void;
  selected: string;
  today: string;
  onSelect: (date: string) => void;
}

export function CalendarSheet({ open, onClose, selected, today, onSelect }: Props) {
  const t = useT();
  const lang = t.lang;
  const [first, setFirst] = useState(monthStart(selected));
  useEffect(() => {
    if (open) setFirst(monthStart(selected));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = Number(addDays(monthStart(first, 1), -1).slice(8));
  const move = (dir: 1 | -1) => {
    haptic.select();
    setFirst(monthStart(first, dir));
  };
  const pick = (date: string) => {
    haptic.select();
    onSelect(date);
    onClose();
  };
  return (
    <BottomSheet open={open} onClose={onClose}>
      <div className="flex flex-col gap-2.5">
        <Card className="px-3 py-4">
          <div className="mb-2 flex items-center gap-1.5 pl-1">
            <h2 className="t-title flex-1">
              {monthTitle(first, lang)} {first.slice(0, 4)}
            </h2>
            <RoundButton icon={ChevronLeft} label={t("s.time.month.prev")} onClick={() => move(-1)} />
            <RoundButton icon={ChevronRight} label={t("s.time.month.next")} onClick={() => move(1)} />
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
            {dateRange(first, days).map((date) => {
              const on = date === selected;
              return (
                <button
                  key={date}
                  type="button"
                  aria-pressed={on}
                  aria-current={date === today ? "date" : undefined}
                  onClick={() => pick(date)}
                  className={`t-body tnum flex h-[46px] items-center justify-center rounded-[15px] ${on ? "bg-accent font-bold text-on-accent" : date === today ? "bg-tint font-bold" : date < today ? "text-text-muted" : "bg-fill font-semibold"}`}
                >
                  {Number(date.slice(8))}
                </button>
              );
            })}
          </div>
        </Card>
        {selected !== today && (
          <Button size="lg" variant="soft" block onClick={() => pick(today)}>
            {t("rel.today")}
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
