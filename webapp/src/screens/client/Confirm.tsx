// S-CONFIRM (F-C2, C-05): the time big on a tinted card, service, master, address and price (or «Зараз / На місці» with
// a prepayment), free-cancellation rule, MainButton that says what happens.
// E1: SLOT_TAKEN → bottom sheet with 3 nearest free times + «Інша дата». E7: one idempotency key per visit
// of this screen, so a double tap makes one booking. E9: the price the server fixed differs → toast.
import { MapPin, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SlotDto } from "../../../../shared/types";
import { prepayAmount, resolvePaymentMode } from "../../../../src/core/pricing";
import { utcToLocal } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { errorToast, useCreateBooking } from "../../api/mutations";
import { keys, queryClient, useMe, useMyBookings, useSalon } from "../../api/queries";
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
import { pickServices, servicesShort, shownMaster, totals } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateLong, dateShort, duration, price, slotLabel, time, timeRange } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";
import { DemoCard } from "./PayWait";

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

  // C-13: over the no-show threshold «pay on site» is not offered (T-PREPAY-REQUIRED).
  const usual = resolvePaymentMode(picked, s.rules.paymentMode);
  const mode = resolvePaymentMode(picked, s.rules.paymentMode, m.mustPrepay);
  const prepay = prepayAmount(sum.priceMinor, mode, s.rules);
  const forced = m.mustPrepay && usual === "onsite" && mode !== "onsite";
  const total = price(sum.priceMinor, lang);
  const cta = prepay === 0 ? t("s.confirm.cta", { time: time(startAt, tz, lang) }) : mode === "full" ? t("s.confirm.cta.full", { price: total }) : t("s.confirm.cta.prepay", { prepay: price(prepay, lang) });
  const deadline = startAt - s.rules.cancelDeadlineH * HOUR_MS;
  const range = timeRange(startAt, startAt + sum.minutes * 60_000, tz, lang);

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
            queryClient.removeQueries({ queryKey: ["availability"] });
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
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.confirm.title")} />

        <div className="relative rounded-lg bg-tint p-[18px]">
          <p className="t-body pr-12 font-semibold">{dateLong(startAt, tz, lang)}</p>
          <p className={`tnum whitespace-nowrap ${range.length > 11 ? "text-[32px] font-bold leading-[48px] tracking-[-0.02em]" : "t-hero"}`}>{range}</p>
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

        <Card className="divide-y divide-border px-4">
          {s.address && <InfoRow className="py-3.5" left={<IconTile icon={MapPin} />} label={t("s.confirm.where")} value={s.address[lang]} />}
          {prepay === 0 ? (
            <div className="flex items-center justify-between gap-3 py-3">
              <span className="flex flex-col">
                <span className="t-body font-semibold">{t("s.confirm.price")}</span>
                <span className="t-footnote text-text-muted">{t("s.confirm.onsite")}</span>
              </span>
              <span className="t-title tnum whitespace-nowrap">{total}</span>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 py-3.5">
              <p className="flex items-center justify-between gap-3">
                <span className="t-body font-bold">{t("s.confirm.now")}</span>
                <span className="t-title tnum">{price(prepay, lang)}</span>
              </p>
              {prepay < sum.priceMinor && (
                <p className="t-body flex justify-between gap-3 text-text-muted">
                  {t("s.confirm.rest")}
                  <span className="tnum">{price(sum.priceMinor - prepay, lang)}</span>
                </p>
              )}
              <p className="t-body flex justify-between gap-3">
                {t("s.confirm.price")}
                <span className="tnum font-bold">{total}</span>
              </p>
            </div>
          )}
        </Card>

        {forced && <p className="t-footnote rounded-lg bg-wait-bg px-4 py-3 text-wait-text">{t("t.prepay_required")}</p>}
        {prepay > 0 && <DemoCard />}
        <p className="t-footnote px-2 text-text-muted">
          {/* A visit so soon that the deadline has passed already: never promise a time in the past. */}
          {deadline > Date.now() ? t("s.confirm.rule", { deadline_date: dateShort(deadline, tz, lang), deadline_time: time(deadline, tz, lang) }) : t("s.confirm.rule.late", { N: s.rules.cancelDeadlineH })}
        </p>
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
