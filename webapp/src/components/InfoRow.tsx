// The line most cards are made of: picture, small label, bold value, note, something on the right.
import { ChevronRight, Pencil, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  /** Avatar or IconTile. */
  left?: ReactNode;
  label?: string;
  value: ReactNode;
  note?: ReactNode;
  right?: ReactNode;
  className?: string;
}

export function InfoRow({ left, label, value, note, right, className = "" }: Props) {
  return (
    <div className={`flex items-center gap-3 text-left ${className}`}>
      {left}
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        {label && <span className="t-footnote text-text-muted">{label}</span>}
        <span className="t-headline">{value}</span>
        {note && <span className="t-footnote text-text-muted">{note}</span>}
      </span>
      {right}
    </div>
  );
}

export function Chevron() {
  return <ChevronRight size={20} className="shrink-0 text-text-muted" aria-hidden="true" />;
}

/** Round 44 px icon button. */
export function RoundButton({ icon: Icon = Pencil, label, onClick, className = "", disabled }: { icon?: LucideIcon; label: string; onClick: () => void; className?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className={`pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fill text-accent disabled:opacity-40 ${className}`}>
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
