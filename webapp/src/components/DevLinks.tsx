// The developer's contacts (D-05): on the profile card and on the «demo is overloaded» screen.
import { MessageCircle } from "lucide-react";
import type { MeDto } from "../../../shared/types";
import { openLink, openTelegramLink } from "../lib/telegram";
import { useT } from "../texts";
import { Button } from "./Button";

export function DevLinks({ links }: { links: MeDto["devLinks"] }) {
  const t = useT();
  if (links.length === 0) return null;
  return (
    <div className="flex w-full flex-col gap-2">
      {links.map((l) => {
        const telegram = l.label.toLowerCase() === "telegram";
        return (
          <Button
            key={l.url}
            size="lg"
            variant="soft"
            className="!bg-surface !text-accent"
            block
            icon={telegram ? <MessageCircle size={19} aria-hidden="true" /> : undefined}
            onClick={() => (l.url.startsWith("https://t.me/") ? openTelegramLink(l.url) : openLink(l.url))}
          >
            {telegram ? t("s.profile.dev.telegram") : l.label}
          </Button>
        );
      })}
    </div>
  );
}
