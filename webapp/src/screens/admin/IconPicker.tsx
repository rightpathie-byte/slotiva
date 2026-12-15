// Icons of the salon's niche (A-05).
import { iconFor } from "../../components/icons";
import { haptic } from "../../lib/telegram";

export function IconPicker({ label, icons, value, onPick }: { label: string; icons: readonly string[]; value: string; onPick: (icon: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="t-footnote font-semibold text-text-muted">{label}</span>
      <div className="flex flex-wrap gap-2">
        {icons.map((name) => {
          const Icon = iconFor(name);
          const on = name === value;
          return (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={on}
              onClick={() => {
                haptic.select();
                onPick(name);
              }}
              className={`pressable flex h-11 w-11 items-center justify-center rounded-md ${on ? "bg-accent text-on-accent" : "bg-surface-soft text-soft-text"}`}
            >
              <Icon size={20} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
