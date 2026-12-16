// «Усі · Ірина · Наталія»: whose visits the day shows. Scrolls sideways on its own.
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { Avatar } from "./Avatar";

interface Props {
  masters: { id: string; name: string; photo: string | null }[];
  value: string | null;
  onChange: (id: string | null) => void;
}

export function MasterFilter({ masters, value, onChange }: Props) {
  const t = useT();
  const chip = (id: string | null, label: string, m?: Props["masters"][number], i = 0) => {
    const on = value === id;
    return (
      <button
        key={id ?? "all"}
        type="button"
        aria-pressed={on}
        onClick={() => {
          haptic.select();
          onChange(id);
        }}
        className={`pressable t-callout flex h-[52px] shrink-0 items-center gap-2 rounded-full font-semibold ${m ? "pl-1.5 pr-4" : "px-5"} ${on ? "bg-accent text-on-accent" : "bg-fill"}`}
      >
        {m && <Avatar name={m.name} photo={m.photo} size={40} index={i} />}
        {label}
      </button>
    );
  };
  return (
    <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3">
      {chip(null, t("adm.all"))}
      {masters.map((m, i) => chip(m.id, m.name, m, i))}
    </div>
  );
}
