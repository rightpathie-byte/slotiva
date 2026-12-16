// D-RESCH for a visit to several masters: the new times of all of them, moved together or not at all.
import type { BookingDto, SalonDto } from "../../../../shared/types";
import { ApiError } from "../../api/client";
import { errorToast, useMoveVisit } from "../../api/mutations";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { toast } from "../../components/Toast";
import { MasterAvatar, VisitPartRow } from "../../components/VisitParts";
import { bookingServices } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { back } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { visitWhen } from "../../lib/visit";
import { useT } from "../../texts";

export function MoveVisitSheet({ open, onClose, salon, moving }: { open: boolean; onClose: () => void; salon: SalonDto; moving: BookingDto[] }) {
  const t = useT();
  const move = useMoveVisit();
  const draft = useDraft();
  const tz = salon.timezone;
  const parts = (draft.parts ?? [])
    .flatMap((p) => {
      const b = moving.find((x) => x.id === p.bookingId);
      return b && p.startAt ? [{ b, master: p.master, startAt: p.startAt, endAt: p.startAt + b.endAt - b.startAt }] : [];
    })
    .sort((a, b) => a.startAt - b.startAt);

  const submit = () =>
    move.mutate(
      { id: moving[0]?.id ?? "", parts: parts.map((p) => ({ bookingId: p.b.id, startAt: p.startAt, master: p.master })) },
      {
        onSuccess: (list) => {
          toast("success", t("t.visit.moved", { when: visitWhen(list, tz, t.lang) }));
          back("/my");
          resetDraft();
        },
        onError: (err) => {
          haptic.error();
          onClose();
          if (!(err instanceof ApiError) || err.code !== "SLOT_TAKEN") return errorToast(err);
          toast("error", t("t.visit.taken"));
          back("/book/time");
          updateDraft({ parts: null, part: null });
        },
      },
    );

  return (
    <BottomSheet open={open} onClose={onClose} title={t("d.visit.move")}>
      <div className="flex flex-col gap-2.5">
        <Card className="divide-y divide-border px-4">
          {parts.map((p) => (
            <VisitPartRow
              key={p.b.id}
              avatar={<MasterAvatar salon={salon} id={p.master} size={46} />}
              startAt={p.startAt}
              endAt={p.endAt}
              tz={tz}
              withDate
              services={bookingServices(p.b, t.lang)}
              note={salon.masters.find((m) => m.id === p.master)?.name ?? t("s.master.any")}
            />
          ))}
        </Card>
        <Button size="lg" block loading={move.isPending} onClick={submit}>
          {t("s.my.reschedule")}
        </Button>
        <Button size="lg" variant="plain" block onClick={onClose}>
          {t("d.resch.keep")}
        </Button>
      </div>
    </BottomSheet>
  );
}
