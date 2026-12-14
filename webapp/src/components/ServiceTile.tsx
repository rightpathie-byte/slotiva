// Category tile on the home screen (05-design §6): icon in surface-soft, name, «від N грн».
import type { LucideIcon } from "lucide-react";

interface Props {
  icon: LucideIcon;
  name: string;
  from: string;
  onClick: () => void;
}

export function ServiceTile({ icon: Icon, name, from, onClick }: Props) {
  return (
    <button type="button" onClick={onClick} className="pressable flex min-h-[84px] flex-col justify-between gap-2 rounded-lg border border-border bg-surface px-3.5 py-3 text-left">
      <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[10px] bg-surface-soft text-accent">
        <Icon size={17} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="t-body line-clamp-2 font-semibold">{name}</span>
        <span className="text-[12px] leading-4 text-text-muted tnum">{from}</span>
      </span>
    </button>
  );
}
