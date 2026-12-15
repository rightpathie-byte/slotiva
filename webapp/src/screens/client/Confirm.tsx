// S-CONFIRM (F-C2, C-05): summary card (6 SummaryRows), address card with a map stub and «Маршрут», name · phone
// with «Змінити», prepayment block, free-cancellation rule (footnote), MainButton with the sum.
// E1: SLOT_TAKEN → bottom sheet with 3 nearest free times + «Інша дата». E7: one idempotency key per visit
// of this screen, so a double tap makes one booking. E9: the price the server fixed differs → toast.
import { MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SlotDto } from "../../../../shared/types";
import { prepayAmount, resolvePaymentMode } from "../../../../src/core/pricing";
import { utcToLocal } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { errorToast, useCreateBooking } from "../../api/mutations";
import { keys, queryClient, useMe, useMyBookings, useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { SummaryRow } from "../../components/SummaryRow";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { mapsUrl, pickServices, servicesShort, totals } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateFull, dateShort, duration, price, slotLabel, time } from "../../lib/format";
import { back, forward, jump } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { DemoCard } from "./PayWait";
import { useT } from "../../texts";

const HOUR_MS = 3_600_000;

export function Confirm() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const upcoming = useMyBookings("upcoming");
  const draft = useDraft();
  const create = useCreateBooking();
  const [key] = useState(() => crypto.randomUUID());
  const [editName, setEditName] = useState(false);
  const [taken, setTaken] = useState<SlotDto[] | null>(null);
  /** Set once the booking exists: the draft is cleared then, and that must not send us back to S-TIME. */
  const done = useRef(false);

  useEffect(() => updateDraft({ step: "/book/confirm" }), []);
  useEffect(() => {
    if (!draft.startAt && !done.current) back("/book/time");
  }, [draft.startAt]);

  const goBack = () => back("/book/time");
  if (salon.error || me.error) {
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
        <div className="flex flex-col gap-4 px-4 pt-4">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-72 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      </Screen>
    );
  }

  const tz = s.timezone;
  const picked = pickServices(s, draft.services);
  const sum = totals(picked);
  const masterName = draft.master === "any" ? t("s.master.any") : (s.masters.find((x) => x.id === draft.master)?.name ?? "");
  const name = draft.name ?? m.clientName ?? m.firstName;

  // C-13: over the no-show threshold «pay on site» is not offered (T-PREPAY-REQUIRED).
  const usual = resolvePaymentMode(picked, s.rules.paymentMode);
  const mode = resolvePaymentMode(picked, s.rules.paymentMode, m.mustPrepay);
  const prepay = prepayAmount(sum.priceMinor, mode, s.rules);
  const forced = m.mustPrepay && usual === "onsite" && mode !== "onsite";
  const cta =
    prepay === 0
      ? t("s.confirm.cta", { time: time(startAt, tz, lang) })
      : mode === "full"
        ? t("s.confirm.cta.full", { price: price(sum.priceMinor, lang) })
        : t("s.confirm.cta.prepay", { prepay: price(prepay, lang) });
  const deadline = startAt - s.rules.cancelDeadlineH * HOUR_MS;
  const route = mapsUrl(s);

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
        onError: (err) => {
          if (!(err instanceof ApiError)) return errorToast(err);
          haptic.error();
          if (err.code === "SLOT_TAKEN") {
            const alt = (err.details.alternatives as SlotDto[] | undefined) ?? [];
            queryClient.removeQueries({ queryKey: ["slots"] });
            queryClient.removeQueries({ queryKey: ["nearest"] });
            setTaken(alt);
          } else if (err.code === "LIMIT_ACTIVE") toast("error", t("t.limit_active", { n: upcoming.data?.length ?? 3 }));
          else if (err.code === "CLIENT_BLOCKED") toast("error", t("s.blocked"));
          else if (err.code === "PREPAY_REQUIRED") {
            toast("error", t("t.prepay_required"));
            queryClient.invalidateQueries({ queryKey: keys.me });
          } else errorToast(err, submit);
        },
      },
    );
  };

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <StepHeader label={t("s.step", { n: 4 })} title={t("s.confirm.title")} />

        <Card className="px-4 py-1.5">
          <div className="divide-y divide-border">
            <SummaryRow label={t("s.confirm.services")} value={servicesShort(picked.map((x) => x.name[lang]))} />
            <SummaryRow label={t("s.confirm.master")} value={masterName} />
            <SummaryRow label={t("s.confirm.date")} value={dateFull(startAt, tz, lang)} />
            <SummaryRow label={t("s.confirm.time")} value={<span className="tnum">{time(startAt, tz, lang)}</span>} />
            <SummaryRow label={t("s.confirm.duration")} value={duration(sum.minutes, lang)} />
            <SummaryRow label={t("s.confirm.price")} value={<span className="tnum">{price(sum.priceMinor, lang)}</span>} />
          </div>
        </Card>

        {s.address && (
          <Card className="flex items-center gap-3 p-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-surface-soft text-accent" aria-hidden="true">
              <MapPin size={24} />
            </span>
            <span className="t-callout min-w-0 flex-1 [overflow-wrap:anywhere]">{s.address[lang]}</span>
            {route && (
              <Button variant="soft" onClick={() => openLink(route)}>
                {t("s.home.directions")}
              </Button>
            )}
          </Card>
        )}

        <Card className="flex flex-col gap-3 p-4">
          {editName ? (
            <TextField label={t("s.contact.name")} value={name} maxLength={60} autoFocus onChange={(e) => updateDraft({ name: e.target.value })} onBlur={() => name.trim() && setEditName(false)} />
          ) : (
            <div className="flex items-center gap-3">
              <span className="t-callout min-w-0 flex-1 truncate font-semibold">
                {name}
                {m.phone ? ` · ${m.phone}` : ""}
              </span>
              <button type="button" onClick={() => setEditName(true)} className="h-11 shrink-0 t-footnote font-semibold text-accent">
                {t("s.confirm.edit")}
              </button>
            </div>
          )}
        </Card>

        {prepay > 0 && (
          <div className="flex flex-col gap-1 rounded-md bg-surface-soft px-4 py-3 text-soft-text">
            {forced && <p className="t-footnote">{t("t.prepay_required")}</p>}
            <p className="t-callout font-semibold tnum">{t("s.confirm.prepay", { prepay: price(prepay, lang), rest: price(sum.priceMinor - prepay, lang) })}</p>
          </div>
        )}

        {prepay > 0 && <DemoCard />}

        <p className="t-footnote text-text-muted">
          {t("s.confirm.rule", { deadline_date: dateShort(deadline, tz, lang), deadline_time: time(deadline, tz, lang) })}
        </p>
      </div>

      <MainButton text={cta} disabled={!name.trim()} progress={create.isPending} onClick={submit} />

      <BottomSheet open={taken !== null} onClose={() => setTaken(null)} title={t("e1.title")}>
        <div className="flex flex-col gap-4">
          {taken && taken.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              {taken.map((x) => (
                <SlotChip
                  key={x.startAt}
                  label={slotLabel(x.startAt, tz, lang)}
                  selected={false}
                  onClick={() => {
                    haptic.select();
                    updateDraft({ startAt: x.startAt, date: utcToLocal(x.startAt, tz).date });
                    setTaken(null);
                  }}
                />
              ))}
            </div>
          )}
          <Button variant="soft" block onClick={() => (setTaken(null), back("/book/time"))}>
            {t("e1.other")}
          </Button>
        </div>
      </BottomSheet>
    </Screen>
  );
}
