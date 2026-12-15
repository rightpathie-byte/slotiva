// On/off switch with its label (the row is the touch target).
import { haptic } from "../lib/telegram";

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        haptic.select();
        onChange(!on);
      }}
      className="flex min-h-11 w-full items-center justify-between gap-4 text-left"
    >
      <span className="t-body font-semibold">{label}</span>
      <span className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 ${on ? "bg-accent" : "bg-border-dashed"}`}>
        <span className={`h-6 w-6 rounded-full bg-surface shadow-card transition-transform duration-150 ${on ? "translate-x-5" : ""}`} />
      </span>
    </button>
  );
}
