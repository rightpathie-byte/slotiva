// Empty / error state (05-design §6, §8): a 72 px icon tile, one sentence, an action.
import type { LucideIcon } from "lucide-react";
import { Button } from "./Button";
import { IconTile } from "./IconTile";

interface Props {
  icon: LucideIcon;
  text: string;
  action?: { label: string; onClick: () => void };
}

export function EmptyState({ icon, text, action }: Props) {
  return (
    <div className="flex flex-col items-center gap-3.5 px-5 py-7 text-center">
      <IconTile icon={icon} size={72} />
      <p className="t-body max-w-[300px]">{text}</p>
      {action && (
        <Button variant="soft" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
