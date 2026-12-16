// The master's own booking (M-01): client with a call, time, services; «Прийшов / Не прийшов» once it has started.
import { useEffect, useState } from "react";
import type { AdminBookingDto } from "../../../../shared/types";
import { useBookingAction } from "../../api/admin";
import { BottomSheet } from "../../components/BottomSheet";
import { Card } from "../../components/Card";
import { StatusBadge } from "../../components/StatusBadge";
import { SummaryRow } from "../../components/SummaryRow";
import { dayWord, timeRange } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { AttendanceButtons, ContactLinks } from "../admin/BookingSheet";

export function MasterBookingSheet({ booking, tz, onClose }: { booking: AdminBookingDto | null; tz: string; onClose: () => void }) {
  const t = useT();
  const now = useNow();
  const action = useBookingAction("master");
  // The last card stays while the sheet slides away.
  const [last, setLast] = useState(booking);
  useEffect(() => {
    if (booking) setLast(booking);
  }, [booking]);
  const b = booking ?? last;
  const started = b !== null && b.startAt <= now;
  return (
    <BottomSheet open={booking !== null} onClose={onClose}>
      {b && (
        <div className="flex flex-col gap-2.5">
          <header className="flex items-start justify-between gap-3 px-2">
            <div className="flex min-w-0 flex-col">
              <h2 className="t-title [overflow-wrap:anywhere]">{b.clientName}</h2>
              {b.clientPhone && <span className="t-body tnum text-text-muted">{b.clientPhone}</span>}
            </div>
            <StatusBadge status={b.status} />
          </header>
          <ContactLinks phone={b.clientPhone} username={null} />
          <Card className="divide-y divide-border px-4 py-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-3">
              <span className="t-title tnum">{timeRange(b.startAt, b.endAt, tz, t.lang)}</span>
              <span className="t-callout">{dayWord(b.startAt, tz, t.lang, now)}</span>
            </div>
            <SummaryRow label={t("adm.b.services")} value={b.items.map((i) => i.name[t.lang]).join(", ")} />
          </Card>
          {started && (
            <AttendanceButtons status={b.status} size="lg" busy={action.isPending ? action.variables?.action : null} onMark={(a) => action.mutate({ id: b.id, action: a, version: b.version })} />
          )}
          {started && b.status === "confirmed" && <p className="t-footnote px-2 text-text-muted">{t("adm.b.mark_note")}</p>}
        </div>
      )}
    </BottomSheet>
  );
}
