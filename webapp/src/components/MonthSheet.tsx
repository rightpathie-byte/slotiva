// «Увесь місяць» (05-design §6): the booking horizon as month grids in a bottom sheet; same day states as DayStrip.
import type { Lang } from "../../../shared/types";
import { WEEKDAY_SHORT } from "../../../src/texts/formats";
import { monthTitle } from "../lib/format";
import { BottomSheet } from "./BottomSheet";
import type { DayItem } from "./DayStrip";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  days: DayItem[];
  selected: string | null;
  onSelect: (date: string) => void;
  lang: Lang;
  /** 0 = Monday … 6 = Sunday of days[0]. */
  firstWeekday: number;
}

export function MonthSheet({ open, onClose, title, days, selected, onSelect, lang, firstWeekday }: Props) {
  // Group days by month, padding the first week of each month.
  const months: { key: string; cells: (DayItem | null)[] }[] = [];
  let wd = firstWeekday;
  for (const d of days) {
    const key = d.date.slice(0, 7);
    let m = months[months.length - 1];
    if (!m || m.key !== key) {
      m = { key, cells: Array.from({ length: wd }, () => null) };
      months.push(m);
    }
    m.cells.push(d);
    wd = (wd + 1) % 7;
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-6">
        {months.map((m) => (
          <div key={m.key} className="flex flex-col gap-2">
            <span className="t-headline">{monthTitle(`${m.key}-01`, lang)}</span>
            <div className="grid grid-cols-7 gap-y-1 text-center">
              {(WEEKDAY_SHORT[lang] ?? []).map((w) => (
                <span key={w} className="text-[12px] leading-6 text-text-muted">
                  {w}
                </span>
              ))}
              {m.cells.map((d, i) =>
                d ? (
                  <button
                    key={d.date}
                    type="button"
                    disabled={d.disabled}
                    onClick={() => {
                      onSelect(d.date);
                      onClose();
                    }}
                    className={`relative mx-auto flex h-10 w-10 items-center justify-center rounded-full text-[15px] font-semibold tnum ${
                      d.date === selected ? "bg-accent text-on-accent" : d.disabled ? "text-text-muted line-through opacity-60" : "text-text"
                    }`}
                  >
                    {d.day}
                    {d.today && d.date !== selected && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-accent" />}
                  </button>
                ) : (
                  <span key={`pad-${i}`} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
