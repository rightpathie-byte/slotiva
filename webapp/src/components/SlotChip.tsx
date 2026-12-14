// Time chip (05-design §6): 44 px, pill; selected — accent fill + glow.
interface Props {
  label: string;
  selected?: boolean;
  onClick: () => void;
  wide?: boolean;
}

export function SlotChip({ label, selected, onClick, wide }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!selected}
      className={`pressable tnum rounded-full transition-colors duration-150 ${wide ? "h-10 px-3.5 t-callout font-semibold" : "h-11 t-body font-semibold"} ${
        selected ? "bg-accent font-bold text-on-accent shadow-glow" : "border border-border bg-surface text-text"
      }`}
    >
      {label}
    </button>
  );
}

/** «Найближчі вільні»: 2–3 chips like «Сьогодні, 17:00». */
export function QuickSlots({ title, items, selected, onPick }: { title: string; items: { key: number; label: string }[]; selected: number | null; onPick: (key: number) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="t-footnote font-semibold text-text-muted">{title}</span>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {items.map((s) => (
          <span key={s.key} className="shrink-0">
            <SlotChip wide label={s.label} selected={selected === s.key} onClick={() => onPick(s.key)} />
          </span>
        ))}
      </div>
    </div>
  );
}
