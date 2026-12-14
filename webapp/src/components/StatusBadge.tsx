// Booking status pill (05-design §2.4): ok / wait / err colors shared by all themes.
import type { BookingStatus } from "../../../shared/types";
import { useT, type TextKey } from "../texts";

const VIEW: Record<BookingStatus, { key: TextKey; tone: string }> = {
  confirmed: { key: "status.confirmed", tone: "bg-ok-bg text-ok-text" },
  completed: { key: "status.completed", tone: "bg-ok-bg text-ok-text" },
  pending_payment: { key: "status.pending_payment", tone: "bg-wait-bg text-wait-text" },
  pending_approval: { key: "status.pending_approval", tone: "bg-wait-bg text-wait-text" },
  cancelled_client: { key: "status.cancelled", tone: "bg-err-bg text-err-text" },
  cancelled_salon: { key: "status.cancelled", tone: "bg-err-bg text-err-text" },
  expired: { key: "status.cancelled", tone: "bg-err-bg text-err-text" },
  no_show: { key: "status.no_show", tone: "bg-err-bg text-err-text" },
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  const t = useT();
  const v = VIEW[status];
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-full px-2.5 t-micro font-semibold ${v.tone}`}>{t(v.key)}</span>;
}
