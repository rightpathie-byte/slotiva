// Booking status pill with an icon (05-design §2.4): tint / wait / err / neutral.
import { Check, Clock, CreditCard, X, type LucideIcon } from "lucide-react";
import type { BookingStatus } from "../../../shared/types";
import { useT, type TextKey } from "../texts";

const OK = "bg-ok-bg text-ok-text";
const WAIT = "bg-wait-bg text-wait-text";
const ERR = "bg-err-bg text-err-text";
const QUIET = "bg-fill text-text-muted";

const VIEW: Record<BookingStatus, { key: TextKey; tone: string; icon: LucideIcon }> = {
  confirmed: { key: "status.confirmed", tone: OK, icon: Check },
  completed: { key: "status.completed", tone: QUIET, icon: Check },
  pending_payment: { key: "status.pending_payment", tone: WAIT, icon: CreditCard },
  pending_approval: { key: "status.pending_approval", tone: WAIT, icon: Clock },
  cancelled_client: { key: "status.cancelled", tone: ERR, icon: X },
  cancelled_salon: { key: "status.cancelled", tone: ERR, icon: X },
  expired: { key: "status.cancelled", tone: ERR, icon: X },
  no_show: { key: "status.no_show", tone: ERR, icon: X },
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  const t = useT();
  const { key, tone, icon: Icon } = VIEW[status];
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-bold leading-4 ${tone}`}>
      <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
      {t(key)}
    </span>
  );
}
