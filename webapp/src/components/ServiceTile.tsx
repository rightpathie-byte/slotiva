// Category tile on the home screen (05-design §6): icon tile, name, «від N грн».
import type { LucideIcon } from "lucide-react";
import { IconTile } from "./IconTile";

interface Props {
  icon: LucideIcon;
  name: string;
  from: string;
  onClick: () => void;
}

export function ServiceTile({ icon, name, from, onClick }: Props) {
  return (
    <button type="button" onClick={onClick} className="pressable flex min-h-[122px] flex-col justify-between gap-2 rounded-lg bg-surface px-4 py-3.5 text-left">
      <IconTile icon={icon} size={42} />
      <span className="flex min-w-0 flex-col">
        <span className="t-body line-clamp-2 font-bold leading-5">{name}</span>
        <span className="t-footnote tnum text-text-muted">{from}</span>
      </span>
    </button>
  );
}
