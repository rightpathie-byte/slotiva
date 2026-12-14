// Nearest booking as a "ticket" (05-design §6, artboard B): label, date + time (title), services · master,
// dashed tear line, «Перенести» action. Solid or soft fill comes from the theme (ticketStyle, §2.5).
import { RefreshCw } from "lucide-react";

interface Props {
  label: string;
  when: string;
  details: string;
  actionText: string;
  onOpen: () => void;
  onAction?: () => void;
}

export function TicketCard({ label, when, details, actionText, onOpen, onAction }: Props) {
  return (
    <div className="flex overflow-hidden rounded-[22px] bg-ticket-bg text-ticket-text">
      <button type="button" onClick={onOpen} className="pressable flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3.5 text-left">
        <span className="t-caption text-ticket-muted">{label}</span>
        <span className="t-title tnum truncate">{when}</span>
        <span className="t-footnote truncate text-ticket-muted">{details}</span>
      </button>
      {onAction && (
        <>
          <div className="my-3 border-l-2 border-dashed border-ticket-dash" />
          <button type="button" onClick={onAction} className="pressable flex w-[84px] shrink-0 flex-col items-center justify-center gap-1 t-footnote font-semibold text-ticket-action">
            <RefreshCw size={20} strokeWidth={2} aria-hidden="true" />
            {actionText}
          </button>
        </>
      )}
    </div>
  );
}
