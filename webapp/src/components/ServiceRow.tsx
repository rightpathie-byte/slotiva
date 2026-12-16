// Service with a checkbox inside a category card (05-design §6): name, duration, «Передоплата» badge, price.
// States: default, selected (filled check), dimmed (limit of 3 reached — still tappable to show the hint).
import { Check } from "lucide-react";
import { motion } from "motion/react";

interface Props {
  name: string;
  duration: string;
  price: string;
  badge?: string;
  selected: boolean;
  dimmed: boolean;
  onToggle: () => void;
}

export function ServiceRow({ name, duration, price, badge, selected, dimmed, onToggle }: Props) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={onToggle}
      className={`flex min-h-[60px] w-full items-center gap-3 border-t border-border py-2.5 text-left transition-opacity duration-150 ${dimmed && !selected ? "opacity-50" : ""}`}
    >
      <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[9px] transition-colors duration-150 ${selected ? "bg-accent text-on-accent" : "border-[1.5px] border-text-muted"}`}>
        {selected && (
          <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ duration: 0.16 }}>
            <Check size={16} strokeWidth={2.8} aria-hidden="true" />
          </motion.span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-body font-semibold leading-5">{name}</span>
        <span className="t-footnote flex flex-wrap items-center gap-x-2 text-text-muted">
          {duration}
          {badge && <span className="t-micro rounded-full bg-wait-bg px-2 font-semibold text-wait-text">{badge}</span>}
        </span>
      </span>
      <span className="t-body tnum shrink-0 font-bold">{price}</span>
    </button>
  );
}
