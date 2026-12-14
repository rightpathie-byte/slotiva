// Two or three options in a pill (S-MY tabs, language). The selected one slides (layout animation).
import { motion } from "motion/react";
import { useId } from "react";
import { haptic } from "../lib/telegram";

interface Props<V extends string> {
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}

export function Segmented<V extends string>({ value, options, onChange }: Props<V>) {
  const id = useId();
  return (
    <div role="tablist" className="flex rounded-full bg-surface-soft p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => {
              if (on) return;
              haptic.select();
              onChange(o.value);
            }}
            className={`relative h-9 flex-1 rounded-full t-callout font-semibold ${on ? "text-text" : "text-text-muted"}`}
          >
            {on && <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-surface shadow-card" transition={{ duration: 0.2 }} />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
