// «Видалити»: asks first; if there are future bookings the server refuses (E10) and hiding is offered instead.
import { useEffect, useState } from "react";
import { staffErrorToast } from "../../api/admin";
import { useDeleteItem } from "../../api/catalog";
import { ApiError } from "../../api/client";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { useT } from "../../texts";

interface Props {
  open: boolean;
  kind: "services" | "masters";
  id: string;
  name: string;
  /** null = already hidden. */
  onHide: (() => void) | null;
  onDeleted: () => void;
  onClose: () => void;
}

export function DeleteSheet({ open, kind, id, name, onHide, onDeleted, onClose }: Props) {
  const t = useT();
  const remove = useDeleteItem(kind);
  const [busy, setBusy] = useState(0);
  useEffect(() => {
    if (open) setBusy(0);
  }, [open]);

  const submit = () =>
    remove.mutate(id, {
      onSuccess: onDeleted,
      onError: (err) => {
        if (err instanceof ApiError && err.code === "HAS_BOOKINGS") setBusy(Number((err.details as { n?: number }).n ?? 1));
        else staffErrorToast(err);
      },
    });

  return (
    <BottomSheet open={open} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="t-body">{busy > 0 ? (onHide ? t.plural("d.delete.busy", busy) : t("d.delete.busy.hidden", { n: busy })) : t("d.delete", { name })}</p>
        {busy > 0 ? (
          onHide && (
            <Button size="lg" block onClick={onHide}>
              {t("adm.hide")}
            </Button>
          )
        ) : (
          <Button size="lg" variant="danger" block loading={remove.isPending} onClick={submit}>
            {t("adm.delete")}
          </Button>
        )}
        <Button size="lg" variant="soft" block onClick={onClose}>
          {t("d.keep")}
        </Button>
      </div>
    </BottomSheet>
  );
}
