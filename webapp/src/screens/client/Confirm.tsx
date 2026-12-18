// S-CONFIRM (F-C2, C-05): the time big on a tinted card, service, master, address and price (or «Зараз / На місці» with
// a prepayment), free-cancellation rule, MainButton that says what happens.
// E1: SLOT_TAKEN → bottom sheet with 3 nearest free times + «Інша дата». E7: one idempotency key per visit
// of this screen, so a double tap makes one booking. E9: the price the server fixed differs → toast.
import { UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SlotDto } from "../../../../shared/types";
import { utcToLocal } from "../../../../src/core/time";
import { useCreateBooking } from "../../api/mutations";
import { queryClient, useMe, useMyBookings, useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { iconFor } from "../../components/icons";
import { IconTile } from "../../components/IconTile";
import { InfoRow, RoundButton } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { toast } from "../../components/Toast";
import { BigRange } from "../../components/VisitParts";
import { pickServices, servicesShort, shownMaster, totals } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateLong, duration, price, slotLabel, time } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";
import { paymentOf, PriceAndRules, refused, useFreshPrice } from "./confirmShared";
import { VisitConfirm } from "./VisitConfirm";

/** One master or several; decided once, so that clearing the draft after the booking changes nothing here. */
export function Confirm() {
  const draft = useDraft();
  const [visit] = useState(() => draft.parts !== null);
  return visit ? <VisitConfirm /> : <OneConfirm />;
}

function OneConfirm() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const upcoming = useMyBookings("upcoming");
  const draft = useDraft();
  const create = useCreateBooking();
  const [key] = useState(() => crypto.randomUUID());
  const [taken, setTaken] = useState<SlotDto[] | null>(null);
  /** Set once the booking exists: the draft is cleared then, and that must not send us back to S-TIME. */
  const done = useRef(false);

  useEffect(() => updateDraft({ step: "/book/confirm" }), []);
  useEffect(() => {
    if (!draft.startAt && !done.current) back("/book/time");
  }, [draft.startAt]);

  useFreshPrice(salon.data ? totals(pickServices(salon.data, draft.services)).priceMinor : null);

  const goBack = () => back("/book/time");
  // A failed refresh is no reason to take away a screen that has its data.
  if ((salon.error && !salon.data) || (me.error && !me.data)) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={salon.error ?? me.error} onRetry={() => (salon.error ? salon.refetch() : me.refetch())} />
      </Screen>
    );
  }

  const s = salon.data;
  const m = me.data;
  const startAt = draft.startAt;
  if (!s || !m || !startAt) {
    return (
      <Screen onBack={goBack}>
        <div className="flex flex-col gap-2.5 px-3 pt-1">
          <StepHeader title={t("s.confirm.title")} />
          <Skeleton className="h-28" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-36" />
        </div>
      </Screen>
    );
  }

  const tz = s.timezone;
  const picked = pickServices(s, draft.services);
  const sum = totals(picked);
  const master = shownMaster(s, draft.services, draft.master);
  const name = draft.name ?? m.clientName ?? m.firstName;

  const { mode, prepay, forced } = paymentOf(s, m, picked, sum.priceMinor);
  const total = price(sum.priceMinor, lang);
  const cta = prepay === 0 ? t("s.confirm.cta", { time: time(startAt, tz, lang) }) : mode === "full" ? t("s.confirm.cta.full", { price: total }) : t("s.confirm.cta.prepay", { prepay: price(prepay, lang) });

  const submit = () => {
    if (create.isPending || !name.trim()) return;
    create.mutate(
      { services: draft.services, master: draft.master, startAt, name: name.trim(), payOnSite: !m.mustPrepay, idempotencyKey: key },
      {
        onSuccess: ({ booking, payment }) => {
          if (booking.totalMinor !== sum.priceMinor) toast("info", t("t.price_updated", { price: price(booking.totalMinor, lang) }));
          queryClient.setQueryData(["booking", booking.id], booking);
          done.current = true;
          resetDraft();
          if (booking.status === "pending_payment") {
            forward(`/pay/${booking.id}`, { replace: true });
            if (payment) openLink(payment.pageUrl);
          } else forward(`/book/success/${booking.id}`, { replace: true });
        },
        onError: (err) => refused(err, t, upcoming.data, (e) => setTaken((e.details.alternatives as SlotDto[] | undefined) ?? []), submit),
      },
    );
  };

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.confirm.title")} />

        <div className="relative rounded-lg bg-tint p-[18px]">
          <p className="t-body pr-12 font-semibold">{dateLong(startAt, tz, lang)}</p>
          <BigRange startAt={startAt} endAt={startAt + sum.minutes * 60_000} tz={tz} />
          <RoundButton label={t("s.confirm.edit")} onClick={goBack} className="absolute right-3 top-3" />
        </div>

        <Card className="px-4 py-3.5">
          <InfoRow
            left={<IconTile icon={iconFor(picked[0]?.icon ?? "")} />}
            label={t("s.confirm.service")}
            value={servicesShort(picked.map((x) => x.name[lang]))}
            note={duration(sum.minutes, lang)}
            right={<RoundButton label={t("s.confirm.edit")} onClick={() => back("/book/services")} />}
          />
        </Card>

        <Card className="px-4 py-3.5">
          <InfoRow
            left={master ? <Avatar name={master.name} photo={master.photo} size={48} index={s.masters.indexOf(master)} /> : <IconTile icon={UsersRound} />}
            label={t("s.confirm.master")}
            value={master?.name ?? t("s.master.any")}
            note={master?.title[lang]}
          />
        </Card>

        <PriceAndRules s={s} total={sum.priceMinor} prepay={prepay} forced={forced} firstAt={startAt} />
      </div>

      {/* The native button lies over a sheet: no two big buttons at once. */}
      {taken === null && (
        <MainButton text={cta} disabled={!name.trim()} progress={create.isPending} onClick={submit} />
      )}

      <BottomSheet open={taken !== null} onClose={() => setTaken(null)} title={t("e1.title")}>
        <div className="flex flex-col gap-2.5">
          {taken?.map((x) => (
            <SlotChip
              key={x.startAt}
              label={slotLabel(x.startAt, tz, lang)}
              onClick={() => {
                haptic.select();
                updateDraft({ startAt: x.startAt, date: utcToLocal(x.startAt, tz).date });
                setTaken(null);
              }}
            />
          ))}
          <Button size="lg" variant="plain" block onClick={() => (setTaken(null), back("/book/time"))}>
            {t("e1.other")}
          </Button>
        </div>
      </BottomSheet>
    </Screen>
  );
}
