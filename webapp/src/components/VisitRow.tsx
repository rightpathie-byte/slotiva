// Rows of the admin's day (05-design §6): who is being served now / next on «Сьогодні», and the day as a list.
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { AdminBookingDto } from "../../../shared/types";
import { time } from "../lib/format";
import { useT } from "../texts";
import { StatusBadge } from "./StatusBadge";

/** «Катерина · Ольга Мороз, чистка · до 12:00»: the pro first, the moment on the right. */
export function MasterVisitRow({ avatar, masterName, b, right, soon, onOpen }: { avatar: ReactNode; masterName: string; b: AdminBookingDto; right: string; soon?: boolean; onOpen: () => void }) {
  const t = useT();
  const services = b.items.map((i) => i.name[t.lang]).join(", ");
  return (
    <button type="button" onClick={onOpen} className="pressable flex min-h-[60px] w-full items-center gap-3 py-1.5 text-left">
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-headline truncate">{masterName}</span>
        <span className="t-callout truncate text-text-muted">{services ? `${b.clientName}, ${services}` : b.clientName}</span>
      </span>
      <span className={`t-callout tnum shrink-0 font-semibold ${soon ? "text-accent" : ""}`}>{right}</span>
    </button>
  );
}

/** «11:00 · Ольга Мороз · Чистка, до 12:00»: the time first, the pro's photo on the right. */
export function DayVisitRow({ b, tz, past, avatar, onOpen }: { b: AdminBookingDto; tz: string; past: boolean; avatar: ReactNode; onOpen: () => void }) {
  const t = useT();
  const services = b.items.map((i) => i.name[t.lang]).join(", ");
  const until = t("adm.until", { time: time(b.endAt, tz, t.lang) }).replace(/ /g, "\u00a0");
  return (
    <button type="button" onClick={onOpen} className="pressable flex min-h-[66px] w-full items-center gap-3 py-2.5 text-left">
      <span className={`t-headline tnum shrink-0 whitespace-nowrap ${t.lang === "en" ? "w-[74px]" : "w-[52px]"} ${past ? "text-text-muted" : ""}`}>{time(b.startAt, tz, t.lang)}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`t-headline truncate ${past ? "text-text-muted" : ""}`}>{b.clientName}</span>
        <span className="t-callout line-clamp-2 text-text-muted">{services ? `${services}, ${until}` : until}</span>
        {b.status !== "confirmed" && b.status !== "completed" && (
          <span className="pt-1.5">
            <StatusBadge status={b.status} />
          </span>
        )}
      </span>
      {avatar}
    </button>
  );
}

/** Visits already over take one line until asked for. */
export function PastToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="pressable flex min-h-[54px] w-full items-center gap-3 text-left text-text-muted">
      <Check size={18} className="shrink-0" aria-hidden="true" />
      <span className="t-callout flex-1">{t.plural("adm.past", count)}</span>
      <ChevronDown size={20} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>
  );
}

/** The current time between the rows of a list. */
export function NowRow({ at }: { at: string }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2.5 py-1.5" aria-label={t("adm.now")}>
      <span className="t-footnote tnum shrink-0 rounded-[8px] bg-text px-2 py-0.5 font-bold text-surface">{at}</span>
      <span className="h-0.5 flex-1 rounded-full bg-text" />
    </div>
  );
}
