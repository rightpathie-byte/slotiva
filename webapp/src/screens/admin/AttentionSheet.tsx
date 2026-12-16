// «Чекають на вас» (S-ADM-HOME): approve or decline right here; a booking waiting for the payment is only explained.
import { Clock, CreditCard } from "lucide-react";
import { useEffect } from "react";
import type { AdminBookingDto, AdminMasterDto } from "../../../../shared/types";
import { useBookingAction } from "../../api/admin";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { InfoRow } from "../../components/InfoRow";
import { dateShort, price, time } from "../../lib/format";
import { useT } from "../../texts";

interface Props {
  open: boolean;
  onClose: () => void;
  list: AdminBookingDto[];
  masters: AdminMasterDto[];
  tz: string;
}

export function AttentionSheet({ open, onClose, list, masters, tz }: Props) {
  const t = useT();
  const lang = t.lang;
  const action = useBookingAction("admin", { tz });
  // The last one is dealt with: nothing to show any more.
  useEffect(() => {
    if (open && list.length === 0) onClose();
  }, [open, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <BottomSheet open={open} onClose={onClose} title={t("adm.wait.title")}>
      <div className="flex flex-col gap-2.5">
        {list.map((b) => {
          const m = masters.find((x) => x.id === b.masterId);
          const toApprove = b.status === "pending_approval";
          const busy = action.isPending && action.variables?.id === b.id ? action.variables.action : null;
          const run = (a: "approve" | "decline") => action.mutate({ id: b.id, action: a, version: b.version });
          const Icon = toApprove ? Clock : CreditCard;
          return (
            <Card key={b.id} className="flex flex-col gap-3.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-wait-bg px-2.5 text-[13px] font-bold leading-4 text-wait-text">
                  <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
                  {t(toApprove ? "adm.wait.tag.approve" : "adm.wait.tag.pay")}
                </span>
                <span className="t-footnote tnum text-text-muted">
                  {dateShort(b.startAt, tz, lang)}, {time(b.startAt, tz, lang)}
                </span>
              </div>
              <InfoRow
                left={<Avatar name={m?.name ?? ""} photo={m?.photo ?? null} size={48} index={m ? masters.indexOf(m) : 0} />}
                value={b.clientName}
                note={`${[b.items.map((i) => i.name[lang]).join(", "), m?.name].filter(Boolean).join(", ")} · ${price(b.totalMinor, lang)}`}
              />
              {toApprove ? (
                <div className="flex gap-2.5">
                  <Button className="flex-1" loading={busy === "approve"} disabled={action.isPending} onClick={() => run("approve")}>
                    {t("adm.b.approve")}
                  </Button>
                  <Button variant="danger" className="flex-1" loading={busy === "decline"} disabled={action.isPending} onClick={() => run("decline")}>
                    {t("adm.b.decline")}
                  </Button>
                </div>
              ) : (
                <p className="t-callout text-text-muted">{t("adm.wait.pay.text")}</p>
              )}
            </Card>
          );
        })}
        <Button size="lg" variant="plain" block onClick={onClose}>
          {t("adm.close")}
        </Button>
      </div>
    </BottomSheet>
  );
}
