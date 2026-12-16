// Day grid (05-design §6, artboard A): a column per master, 96 px per hour, breaks and closed time hatched, the «now»
// line. Tap on free time → new booking; long press → block time (F-A3, F-A4). Scrolls inside its own box, so the
// masters' names and the hours stay in view.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { AdminBookingDto, AdminMasterDto, AdminScheduleDto, BookingStatus, TimeOffDto } from "../../../shared/types";
import { subtractRanges } from "../../../src/core/slots";
import { addDays, dayRangeUtc, localToUtc, utcToLocal } from "../../../src/core/time";
import { minute, timeRange } from "../lib/format";
import { ADMIN_STEP_MIN, blockLines, dayBookings, gridBounds, shortName, workSpans } from "../lib/schedule";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";

/** A 15-minute visit must hold one readable line, a half-hour one — two (GR-01). */
const HOUR_PX = 96;
const COLUMN = "min-w-[136px]";
const LONG_PRESS_MS = 500;

const TONE: Partial<Record<BookingStatus, string>> = {
  confirmed: "bg-ok-bg text-ok-text",
  pending_payment: "bg-wait-bg text-wait-text",
  pending_approval: "bg-wait-bg text-wait-text",
  no_show: "bg-err-bg text-err-text",
  completed: "border border-border bg-surface text-text-muted",
};

interface Props {
  s: AdminScheduleDto;
  masters: AdminMasterDto[];
  date: string;
  tz: string;
  now: number;
  onOpen: (b: AdminBookingDto) => void;
  onFree: (masterId: string, startAt: number) => void;
  onLongPress: (masterId: string, startAt: number) => void;
  onTimeOff: (o: TimeOffDto) => void;
}

export function ScheduleGrid({ s, masters, date, tz, now, onOpen, onFree, onLongPress, onTimeOff }: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const longDone = useRef(false);

  const { from, to } = gridBounds(s, masters.map((m) => m.id), date, tz);
  const y = (min: number) => ((min - from) / 60) * HOUR_PX;
  const day = dayRangeUtc(date, tz);
  /** Minute of this day; moments of another day are clamped to its edges. */
  const minuteOf = (ms: number) => (ms <= day.from ? 0 : ms >= day.to ? 24 * 60 : utcToLocal(ms, tz).minute);
  const height = y(to);
  const isToday = now >= day.from && now < day.to;
  const nowMin = minuteOf(now);

  // Open at the current hour.
  useEffect(() => {
    if (box.current) box.current.scrollTop = isToday ? Math.max(0, y(nowMin) - HOUR_PX) : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const startAtOf = (clientY: number, el: HTMLElement) => {
    const min = from + ((clientY - el.getBoundingClientRect().top) / HOUR_PX) * 60;
    return localToUtc(date, Math.max(from, Math.floor(min / ADMIN_STEP_MIN) * ADMIN_STEP_MIN), tz);
  };
  const stopPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => stopPress, []);
  const startPress = (e: ReactPointerEvent<HTMLElement>, masterId: string) => {
    stopPress();
    longDone.current = false;
    const at = startAtOf(e.clientY, e.currentTarget);
    const timer = setTimeout(() => {
      longDone.current = true;
      haptic.medium();
      onLongPress(masterId, at);
    }, LONG_PRESS_MS);
    press.current = { timer, x: e.clientX, y: e.clientY };
  };

  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60);
  return (
    <div ref={box} className="relative max-h-[68vh] overflow-auto overscroll-contain rounded-lg border border-border bg-surface select-none">
      <div className="sticky top-0 z-10 flex w-max min-w-full border-b border-border bg-surface">
        <span className="sticky left-0 z-10 w-12 shrink-0 bg-surface" />
        {masters.map((m) => (
          <span key={m.id} className={`t-footnote ${COLUMN} flex-1 truncate border-l border-border px-1.5 py-2.5 text-center font-semibold`}>
            {m.name.split(" ")[0]}
          </span>
        ))}
      </div>
      <div className="relative flex w-max min-w-full" style={{ height }}>
        <div className="sticky left-0 z-[5] w-12 shrink-0 bg-surface">
          {hours.map((h) => (
            <span key={h} className="t-micro tnum absolute right-1.5 text-text-muted" style={{ top: y(h) + 2 }}>
              {minute(h, t.lang, true)}
            </span>
          ))}
        </div>
        {masters.map((m) => {
          const free = workSpans(s, m.id, date, tz);
          const closed = subtractRanges([[localToUtc(date, from, tz), to >= 24 * 60 ? localToUtc(addDays(date, 1), 0, tz) : localToUtc(date, to, tz)]], free);
          const offs = s.timeOff.filter((o) => o.masterId === m.id && o.startAt < day.to && o.endAt > day.from);
          return (
            <div
              key={m.id}
              className={`relative ${COLUMN} flex-1 border-l border-border`}
              onPointerDown={(e) => startPress(e, m.id)}
              onPointerMove={(e) => press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8 && stopPress()}
              onPointerUp={stopPress}
              onPointerCancel={stopPress}
              onPointerLeave={stopPress}
              onContextMenu={(e) => e.preventDefault()}
              onClick={(e) => {
                if (longDone.current) return;
                onFree(m.id, startAtOf(e.clientY, e.currentTarget));
              }}
            >
              {hours.map((h) => (
                <span key={h} className="pointer-events-none absolute inset-x-0 border-t border-border" style={{ top: y(h) }} />
              ))}
              {closed.map(([a, b]) => (
                <span key={a} className="hatched pointer-events-none absolute inset-x-0" style={{ top: y(minuteOf(a)), height: y(minuteOf(b)) - y(minuteOf(a)) }} />
              ))}
              {offs.map((o) => {
                const top = Math.max(from, minuteOf(o.startAt));
                const bottom = Math.min(to, minuteOf(o.endAt));
                if (bottom <= top) return null;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTimeOff(o);
                    }}
                    className="t-micro absolute inset-x-0.5 flex items-start overflow-hidden rounded-[8px] p-1 text-left text-text"
                    style={{ top: y(top), height: y(bottom) - y(top) }}
                  >
                    <span className="rounded-[6px] bg-surface px-1">{o.note ?? t("adm.block.closed")}</span>
                  </button>
                );
              })}
              {dayBookings(s.bookings, date, tz, m.id).map((b) => {
                const top = minuteOf(b.startAt);
                const px = Math.max(22, y(minuteOf(b.endAt)) - y(top) - 2);
                const lines = blockLines(px);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(b);
                    }}
                    className={`absolute inset-x-0.5 @container flex flex-col overflow-hidden rounded-[10px] px-2 text-left ${lines.name === 1 && !lines.time ? "justify-center" : "py-[5px]"} ${TONE[b.status] ?? "bg-fill text-tint-accent"}`}
                    style={{ top: y(top) + 1, height: px }}
                  >
                    {/* One line: «Євген Д.» in a narrow column, the whole name where it fits. */}
                    <span className={`text-[13px] font-bold leading-4 ${lines.name === 2 ? "line-clamp-2" : "truncate"}`}>
                      {lines.name === 2 ? (
                        b.clientName
                      ) : (
                        <>
                          <span className="@[190px]:hidden">{shortName(b.clientName)}</span>
                          <span className="hidden @[190px]:inline">{b.clientName}</span>
                        </>
                      )}
                    </span>
                    {lines.time && <span className="t-micro tnum truncate">{timeRange(b.startAt, b.endAt, tz, t.lang)}</span>}
                    {lines.service > 0 && <span className={`t-micro ${lines.service === 2 ? "line-clamp-2" : "truncate"}`}>{b.items.map((i) => i.name[t.lang]).join(", ")}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
        {isToday && nowMin >= from && nowMin <= to && <span className="pointer-events-none absolute inset-x-0 z-[6] h-0.5 bg-[var(--now-line)]" style={{ top: y(nowMin) }} />}
      </div>
    </div>
  );
}
