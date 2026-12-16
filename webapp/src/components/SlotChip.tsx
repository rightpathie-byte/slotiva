// Time chip (05-design §6): 46 px, radius 15; selected — accent fill.
interface Props {
  label: string;
  selected?: boolean;
  /** As wide as its label (names in a wrapping row), not the whole cell. */
  wide?: boolean;
  onClick: () => void;
}

export function SlotChip({ label, selected, wide, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!selected}
      className={`pressable tnum h-[46px] whitespace-nowrap rounded-[15px] font-semibold transition-colors duration-150 ${wide ? "t-callout max-w-full truncate px-4" : `w-full ${label.length > 6 && label.length < 9 ? "t-footnote" : "t-body"}`} ${
        selected ? "bg-accent text-on-accent" : "bg-fill text-text"
      }`}
    >
      {label}
    </button>
  );
}

export interface QuickSlot {
  key: number;
  /** «Найраніше». */
  title?: string;
  time: string;
  day: string;
}

/** Up to three suggested times side by side (05-design §6): tall cards on S-TIME, compact ones inside a card. */
export function QuickSlots({ items, selected, onPick, compact }: { items: QuickSlot[]; selected: number | null; onPick: (key: number) => void; compact?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="flex gap-2">
      {items.map((s) => {
        const on = selected === s.key;
        const muted = on ? "" : "text-text-muted";
        return (
          <button
            key={s.key}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(s.key)}
            className={`pressable tnum min-w-0 flex-1 transition-colors duration-150 ${compact ? "h-[58px] rounded-[18px] px-1 text-center" : "min-h-[88px] rounded-[20px] px-3 py-2.5 text-left"} ${on ? "bg-accent text-on-accent" : "bg-fill"}`}
          >
            <span className={`block truncate text-[13px] leading-[18px] ${muted}`}>{compact ? s.day : s.title}</span>
            <span className={`block whitespace-nowrap font-bold ${s.time.length > 5 ? "text-[17px] leading-6" : compact ? "text-[18px] leading-[22px]" : "text-[22px] leading-[26px] tracking-[-0.02em]"}`}>{s.time}</span>
            {!compact && <span className="t-footnote block font-medium leading-4">{s.day}</span>}
          </button>
        );
      })}
    </div>
  );
}
