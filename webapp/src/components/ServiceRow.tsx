// Service with a checkbox (05-design §6): name, duration · price, «Передоплата» badge.
// States: default, selected (accent border + check), disabled (limit of 3 reached — still tappable to show the hint).
import { Check } from "lucide-react";
import { motion } from "motion/react";

interface Props {
  name: string;
  meta: string;
  badge?: string;
  selected: boolean;
  dimmed: boolean;
  onToggle: () => void;
}

export function ServiceRow({ name, meta, badge, selected, dimmed, onToggle }: Props) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={onToggle}
      className={`pressable flex w-full items-center gap-3 rounded-md border bg-surface px-4 py-3 text-left transition-[border-color,opacity] duration-150 ${
        selected ? "border-accent" : "border-border"
      } ${dimmed && !selected ? "opacity-40" : ""}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-body line-clamp-2 font-semibold">{name}</span>
        <span className="flex flex-wrap items-center gap-2">
          <span className="t-footnote tnum text-text-muted">{meta}</span>
          {badge && <span className="t-micro rounded-full bg-wait-bg px-2 py-0.5 font-semibold text-wait-text">{badge}</span>}
        </span>
      </span>
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-150 ${selected ? "border-accent bg-accent text-on-accent" : "border-border-dashed"}`}>
        {selected && (
          <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ duration: 0.16 }}>
            <Check size={14} strokeWidth={3} aria-hidden="true" />
          </motion.span>
        )}
      </span>
    </button>
  );
}
