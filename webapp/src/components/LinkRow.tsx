// A row that opens something: icon, name, a word about what is inside, a chevron. Lives in a `divide-y` card.
import type { LucideIcon } from "lucide-react";
import { IconTile } from "./IconTile";
import { Chevron, InfoRow } from "./InfoRow";

export function LinkRow({ icon, label, note, onClick }: { icon: LucideIcon; label: string; note?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="pressable block min-h-[60px] w-full py-2.5">
      <InfoRow left={<IconTile icon={icon} size={48} quiet />} value={label} note={note} right={<Chevron />} />
    </button>
  );
}
