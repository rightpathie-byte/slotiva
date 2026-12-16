// «Оберіть майстра» (S-MASTER, C-03) as a sheet over S-TIME: «Будь-який вільний» first, then the masters who do ALL
// the chosen services.
import { Check, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import type { SalonMaster } from "../lib/booking";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { Avatar } from "./Avatar";
import { BottomSheet } from "./BottomSheet";
import { IconTile } from "./IconTile";
import { InfoRow } from "./InfoRow";
import { MasterNote } from "./Rating";

interface Props {
  open: boolean;
  onClose: () => void;
  masters: SalonMaster[];
  /** Avatar colors follow the salon's full list. */
  indexOf: (id: string) => number;
  selected: string;
  onPick: (id: string) => void;
}

export function MasterSheet({ open, onClose, masters, indexOf, selected, onPick }: Props) {
  const t = useT();
  const row = (id: string, left: ReactNode, name: string, note: ReactNode) => (
    <button
      key={id}
      type="button"
      role="radio"
      aria-checked={selected === id}
      onClick={() => {
        haptic.select();
        onPick(id);
        onClose();
      }}
      className={`pressable rounded-[22px] bg-surface px-3.5 py-[11px] ${selected === id ? "ring-2 ring-inset ring-accent" : ""}`}
    >
      <InfoRow left={left} value={name} note={note} right={selected === id && <Check size={22} strokeWidth={2.6} className="shrink-0 text-accent" aria-hidden="true" />} />
    </button>
  );
  return (
    <BottomSheet open={open} onClose={onClose} title={t("s.master.title")}>
      <div role="radiogroup" aria-label={t("s.master.title")} className="flex flex-col gap-2.5">
        {row("any", <IconTile icon={UsersRound} size={50} />, t("s.master.any"), t("s.master.any.text"))}
        {masters.map((m) =>
          row(
            m.id,
            <Avatar name={m.name} photo={m.photo} size={50} index={indexOf(m.id)} />,
            m.name,
            <MasterNote title={m.title[t.lang]} rating={m.rating} withCount />,
          ),
        )}
      </div>
    </BottomSheet>
  );
}
