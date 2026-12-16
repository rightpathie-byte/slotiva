// The day of a week row: weekday over the number, today filled (admin's and master's week).
import { dayCell } from "../lib/format";
import { useT } from "../texts";

export function DayTile({ date, on }: { date: string; on: boolean }) {
  const t = useT();
  const cell = dayCell(date, t.lang);
  return (
    <span className={`flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center rounded-[18px] ${on ? "bg-accent text-on-accent" : "bg-fill"}`}>
      <span className="t-micro">{cell.weekday}</span>
      <span className="t-headline tnum">{cell.day}</span>
    </span>
  );
}
