// The one-time invite link of a pro or an admin (F-A6, A-12). One master given = nothing to choose.
import { useState } from "react";
import type { InviteDto } from "../../../../shared/types";
import { useInvite } from "../../api/admin";
import { Button } from "../../components/Button";
import { SlotChip } from "../../components/SlotChip";
import { toast } from "../../components/Toast";
import { useT } from "../../texts";

export function InviteBody({ role, masters }: { role: "master" | "admin"; masters: { id: string; name: string }[] }) {
  const t = useT();
  const invite = useInvite();
  const [masterId, setMasterId] = useState<string | null>(masters.length === 1 ? masters[0]!.id : null);
  const [made, setMade] = useState<InviteDto | null>(null);

  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.link);
      toast("success", t("t.copied"));
    } catch {
      /* no clipboard access: the link is on the screen and can be selected by hand */
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {role === "master" && masters.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {masters.map((m) => (
            <SlotChip
              key={m.id}
              wide
              label={m.name}
              selected={m.id === masterId}
              onClick={() => {
                setMasterId(m.id);
                setMade(null);
              }}
            />
          ))}
        </div>
      )}
      <p className="t-callout px-2">{t(role === "master" ? "adm.invite.master" : "adm.invite.admin")}</p>
      <p className="t-footnote px-2 text-text-muted">{t("adm.invite.rule")}</p>
      {made ? (
        <>
          <p className="t-footnote rounded-md bg-fill p-3 text-tint-accent select-all [overflow-wrap:anywhere]">{made.link}</p>
          <Button size="lg" block onClick={copy}>
            {t("adm.invite.copy")}
          </Button>
        </>
      ) : (
        <Button size="lg" block disabled={role === "master" && !masterId} loading={invite.isPending} onClick={() => invite.mutate(role === "master" ? masterId : null, { onSuccess: setMade })}>
          {t(role === "master" ? "adm.more.invite_master" : "adm.more.invite_admin")}
        </Button>
      )}
    </div>
  );
}
