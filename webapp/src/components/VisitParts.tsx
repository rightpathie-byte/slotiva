// The masters of one visit under one another: photo, time, service, master (decision 113).
import type { ReactNode } from "react";
import type { SalonDto } from "../../../shared/types";
import { dateShort, timeRange } from "../lib/format";
import { useT } from "../texts";
import { Avatar } from "./Avatar";

/** 10:00–11:30 in the biggest size that fits: the English one with AM and PM is longer. */
export function BigRange({ startAt, endAt, tz }: { startAt: number; endAt: number; tz: string }) {
  const range = timeRange(startAt, endAt, tz, useT().lang);
  return <p className={`tnum whitespace-nowrap ${range.length > 11 ? "text-[32px] font-bold leading-[48px] tracking-[-0.02em]" : "t-hero max-[350px]:!text-[32px]"}`}>{range}</p>;
}

export function MasterAvatar({ salon, id, name = "", size }: { salon: SalonDto; id: string | null; name?: string; size: number }) {
  const i = salon.masters.findIndex((m) => m.id === id);
  return <Avatar name={salon.masters[i]?.name ?? name} photo={salon.masters[i]?.photo ?? null} size={size} index={Math.max(0, i)} />;
}

interface RowProps {
  avatar: ReactNode;
  startAt: number;
  endAt: number;
  tz: string;
  /** Parts on different days: each names its own. */
  withDate?: boolean;
  services: string;
  note: string;
  right?: ReactNode;
}

export function VisitPartRow({ avatar, startAt, endAt, tz, withDate, services, note, right }: RowProps) {
  const { lang } = useT();
  return (
    <div className="flex items-center gap-3 py-3 text-left">
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        {withDate && <span className="t-footnote text-text-muted">{dateShort(startAt, tz, lang)}</span>}
        <span className="t-headline tnum">{timeRange(startAt, endAt, tz, lang)}</span>
        <span className="t-callout">{services}</span>
        <span className="t-footnote text-text-muted">{note}</span>
      </span>
      {right}
    </div>
  );
}
