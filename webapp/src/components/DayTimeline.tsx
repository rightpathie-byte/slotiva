// One master's day in the scale of time (S-MASTER-DAY): the hours on the left, a block per visit, the «now» line.
import { Check, ChevronRight, X } from "lucide-react";
import type { AdminBookingDto } from "../../../shared/types";
import { minute, time } from "../lib/format";
import { TAP_PX, tapZones, timelineBounds, timelineHourPx, visitMinutes } from "../lib/schedule";
import { useT } from "../texts";

interface Props {
  list: AdminBookingDto[];
  tz: string;
  /** Minute of the day; null = not today. */
  nowMin: number | null;
  now: number;
  /** The visit of the card above: the only one in the accent color. */
  activeId: string | null;
  onOpen: (b: AdminBookingDto) => void;
}

/** Enough room for the second line. */
const TWO_LINES_PX = 58;

function tone(b: AdminBookingDto, now: number, active: boolean): string {
  if (active) return "bg-accent text-on-accent";
  if (b.status === "no_show") return "bg-err-bg text-err-text";
  if (b.status === "completed" || b.endAt <= now) return "bg-fill text-text-muted";
  if (b.status !== "confirmed") return "bg-wait-bg text-wait-text";
  return "bg-tint-strong text-text";
}

export function DayTimeline({ list, tz, nowMin, now, activeId, onOpen }: Props) {
  const t = useT();
  const px = timelineHourPx(list, tz);
  const zones = tapZones(list, tz);
  const { from, to } = timelineBounds(list, tz, nowMin);
  const y = (min: number) => ((min - from) / 60) * px;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const left = t.lang === "en" ? "left-[74px]" : "left-[60px]";
  return (
    <div className="relative my-2" style={{ height: y(to) + 20 }}>
      {hours.map((h) => (
        <span key={h} className="pointer-events-none absolute inset-x-0 border-t border-border" style={{ top: y(h) }}>
          <span className="t-footnote tnum text-text-muted">{minute(h % 1440, t.lang)}</span>
        </span>
      ))}
      {nowMin !== null && nowMin >= from && nowMin <= to && (
        // Under the visits, so it never strikes through a name.
        <div className="pointer-events-none absolute inset-x-0 flex -translate-y-1/2 items-center" style={{ top: y(nowMin) }} aria-label={t("adm.now")}>
          <span className="t-footnote tnum relative z-10 rounded-[8px] bg-text px-1.5 py-0.5 font-bold text-surface">{minute(nowMin, t.lang)}</span>
          <span className="mr-3 h-0.5 flex-1 bg-text" />
        </div>
      )}
      {list.map((b, i) => {
        const m = visitMinutes(b, tz);
        const h = Math.max(30, y(m.end) - y(m.start) - 3);
        // The button reaches into the free time around a short visit; the block is drawn inside it.
        const zone = zones[i]!;
        const top = y(m.start) + 1;
        const missing = Math.max(0, TAP_PX - h);
        const below = Math.min(missing / 2, Math.max(0, y(zone.end) - top - h));
        const above = Math.min(missing - below, Math.max(0, top - y(zone.start)));
        const tall = h >= TWO_LINES_PX;
        const Icon = b.status === "no_show" ? X : b.status === "completed" ? Check : ChevronRight;
        const services = b.items.map((i) => i.name[t.lang]).join(", ");
        const until = t("adm.until", { time: time(b.endAt, tz, t.lang) });
        return (
          <button
            key={b.id}
            type="button"
            onClick={() => onOpen(b)}
            className={`pressable absolute right-0 text-left ${left}`}
            style={{ top: top - above, height: h + above + below, paddingTop: above, paddingBottom: below }}
          >
            <span className={`flex h-full gap-2 overflow-hidden rounded-[15px] pl-3.5 pr-3 ${tall ? "items-start py-2.5" : "items-center"} ${tone(b, now, b.id === activeId)}`}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-callout tnum truncate font-bold">
                  {time(b.startAt, tz, t.lang)} {b.clientName}
                </span>
                {tall && <span className="t-footnote tnum truncate">{services ? `${services}, ${until}` : until}</span>}
              </span>
              <Icon size={18} className="shrink-0" aria-hidden="true" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
