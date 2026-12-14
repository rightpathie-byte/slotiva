// Empty / error state (05-design §6, §8): 40 px icon in a surface-soft circle, one sentence, an action.
import type { LucideIcon } from "lucide-react";
import { Button } from "./Button";

interface Props {
  icon: LucideIcon;
  text: string;
  action?: { label: string; onClick: () => void };
}

export function EmptyState({ icon: Icon, text, action }: Props) {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-surface-soft text-soft-text">
        <Icon size={40} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="t-body max-w-[300px] text-text-muted">{text}</p>
      {action && (
        <Button variant="soft" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
