// Day or week switcher of the schedules: arrows, title, «Сьогодні». SwipeArea adds the same by swipe (S-ADM-SCHEDULE).
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useRef, type ReactNode } from "react";
import { swipeDir } from "../lib/swipe";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";

interface Props {
  title: string;
  subtitle?: string;
  onMove: (dir: -1 | 1) => void;
  /** A tap on the date (a calendar). */
  onPick?: () => void;
  /** Takes the place of the arrows (the «Демо» capsule). */
  right?: ReactNode;
  /** Shown when the current day is not on the screen. */
  onToday?: (() => void) | null;
}

export function DayArrow({ dir, onMove }: { dir: -1 | 1; onMove: (dir: -1 | 1) => void }) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t(dir < 0 ? "adm.prev" : "adm.next_day")}
      onClick={() => {
        haptic.select();
        onMove(dir);
      }}
      className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fill"
    >
      {dir < 0 ? <ChevronLeft size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}
    </button>
  );
}

export function DateNav({ title, subtitle, onMove, onPick, right, onToday }: Props) {
  const t = useT();
  return (
    <div className="flex items-center gap-2 pl-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="t-display truncate">{title}</h1>
        {(subtitle || onToday) && (
          <span className="t-callout flex items-center gap-2 text-text-muted">
            {onPick ? (
              <button type="button" aria-label={t("adm.calendar")} onClick={onPick} className="-my-2 flex min-h-11 items-center gap-1 text-left">
                {subtitle}
                <ChevronDown size={16} className="shrink-0" aria-hidden="true" />
              </button>
            ) : (
              subtitle
            )}
            {onToday && (
              <button type="button" onClick={onToday} className="-my-3 py-3 font-semibold text-accent">
                {t("rel.today")}
              </button>
            )}
          </span>
        )}
      </div>
      {right ?? (
        <>
          <DayArrow dir={-1} onMove={onMove} />
          <DayArrow dir={1} onMove={onMove} />
        </>
      )}
    </div>
  );
}

/** True when the finger is on something that scrolls sideways itself (master chips, a wide grid). */
function scrollsSideways(from: EventTarget, root: Element): boolean {
  for (let el = from instanceof Element ? from : null; el && el !== root; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/**
 * The whole page reacts: a horizontal swipe moves the date, vertical scrolling is left alone. `touch-pan-y` keeps the
 * browser from claiming the horizontal move (Android then cancels the touch).
 */
export function SwipeArea({ onMove, className = "", children }: { onMove: (dir: -1 | 1) => void; className?: string; children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className={`min-h-[85vh] touch-pan-y ${className}`}
      onTouchStart={(e) => {
        const p = e.touches[0];
        start.current = p && e.touches.length === 1 && !scrollsSideways(e.target, e.currentTarget) ? { x: p.clientX, y: p.clientY } : null;
      }}
      onTouchMove={(e) => {
        const p = e.touches[0];
        const s = start.current;
        if (!p || !s) return;
        const dir = swipeDir(p.clientX - s.x, p.clientY - s.y);
        if (!dir) return;
        start.current = null;
        haptic.select();
        onMove(dir);
      }}
      onTouchEnd={() => (start.current = null)}
      onTouchCancel={() => (start.current = null)}
    >
      {children}
    </div>
  );
}

/** The day's content slides in from the side it was moved to, so the change is visible. */
export function DaySlide({ date, children }: { date: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  const prev = useRef(date);
  const from = useRef(0);
  if (prev.current !== date) {
    from.current = date > prev.current ? 40 : -40;
    prev.current = date;
  }
  return (
    <motion.div key={date} initial={from.current === 0 ? false : { opacity: 0, x: reduce ? 0 : from.current }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reduce ? 0.15 : 0.2, ease: [0.2, 0.8, 0.2, 1] }}>
      {children}
    </motion.div>
  );
}
