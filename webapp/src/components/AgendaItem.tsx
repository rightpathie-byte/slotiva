// Agenda rows (05-design §6): time on the left, a card on the right; past visits are dimmed.
import type { ReactNode } from "react";
import type { AdminBookingDto } from "../../../shared/types";
import { time, timeRange } from "../lib/format";
import { useT } from "../texts";
import { Card } from "./Card";
import { StatusBadge } from "./StatusBadge";

function Row({ at, children }: { at: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="t-footnote tnum w-[58px] shrink-0 pt-3.5 font-semibold text-text-muted">{at}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

interface ItemProps {
  b: AdminBookingDto;
  tz: string;
  past: boolean;
  /** Admin agenda: who does it. */
  masterName?: string;
  avatar?: ReactNode;
  onOpen?: () => void;
  footer?: ReactNode;
}

export function AgendaItem({ b, tz, past, masterName, avatar, onOpen, footer }: ItemProps) {
  const t = useT();
  const services = b.items.map((i) => i.name[t.lang]).join(", ");
  return (
    <Row at={time(b.startAt, tz, t.lang)}>
      <Card onClick={onOpen} className="flex flex-col gap-3 p-3">
        <div className={`flex items-start gap-3 ${past ? "opacity-55" : ""}`}>
          {avatar}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="t-body truncate font-semibold">{b.clientName}</span>
            <span className="t-footnote line-clamp-2 text-text-muted">{masterName ? `${services} · ${masterName}` : services}</span>
            <span className="t-footnote tnum text-text-muted">{timeRange(b.startAt, b.endAt, tz, t.lang)}</span>
          </div>
          {b.status !== "confirmed" && <StatusBadge status={b.status} />}
        </div>
        {footer}
      </Card>
    </Row>
  );
}

export function NowLine() {
  const t = useT();
  return (
    <div className="flex items-center gap-3" aria-label={t("adm.now")}>
      <span className="t-micro w-[58px] shrink-0 font-bold text-[var(--now-line)]">{t("adm.now")}</span>
      <span className="h-0.5 flex-1 rounded-full bg-[var(--now-line)]" />
    </div>
  );
}
