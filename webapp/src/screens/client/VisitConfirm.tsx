// S-CONFIRM for a visit to several masters (decision 113): one price, one button, all of them booked or none.
import { UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCreateVisit } from "../../api/mutations";
import { queryClient, useMe, useMyBookings, useSalon } from "../../api/queries";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { BigRange, MasterAvatar, VisitPartRow } from "../../components/VisitParts";
import { pickServices, servicesShort, shownMaster, totals } from "../../lib/booking";
import { openPart, resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateLong, price } from "../../lib/format";
import { failed } from "../../lib/failed";
import { back, forward } from "../../lib/nav";
import { openLink } from "../../lib/telegram";
import { days, partMs, span, visitWhen } from "../../lib/visit";
import { useT } from "../../texts";
import { paymentOf, PriceAndRules, refused, useFreshPrice } from "./confirmShared";

export function VisitConfirm() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const s = salon.data;
  const m = me.data;
  const upcoming = useMyBookings("upcoming");
  const draft = useDraft();
  const create = useCreateVisit();
  const [key] = useState(() => crypto.randomUUID());
  /** Booked: the draft is cleared then, and that must not send us back. */
  const done = useRef(false);
  const ready = !!draft.parts?.every((p) => p.startAt !== null);

  useEffect(() => updateDraft({ step: "/book/confirm", part: null }), []);
  useEffect(() => {
    if (!ready && !done.current) back(draft.parts ? "/book/parts" : "/book/time");
  }, [draft.parts, ready]);

  useFreshPrice(s ? totals(pickServices(s, draft.services)).priceMinor : null);

  const goBack = () => back("/book/time");
  const bad = failed(salon, me);
  if (bad) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={bad.error} onRetry={() => bad.refetch()} />
      </Screen>
    );
  }
  if (!s || !m || !draft.parts || !ready) {
    return (
      <Screen onBack={goBack}>
        <div className="flex flex-col gap-2.5 px-3 pt-1">
          <StepHeader title={t("s.confirm.title")} />
          <Skeleton className="h-32" />
          <Skeleton className="h-72" />
        </div>
      </Screen>
    );
  }

  const tz = s.timezone;
  const picked = pickServices(s, draft.services);
  const total = totals(picked).priceMinor;
  const { prepay, mode, forced } = paymentOf(s, m, picked, total);
  const parts = draft.parts
    .map((p, index) => ({ ...p, index, startAt: p.startAt as number, endAt: (p.startAt as number) + partMs(p, picked, []) }))
    .sort((a, b) => a.startAt - b.startAt);
  const several = days(parts, tz).length > 1;
  const all = span(parts);
  const name = draft.name ?? m.clientName ?? m.firstName;
  const cta = prepay === 0 ? t(picked.length > 2 ? "s.visit.cta.3" : "s.visit.cta.2") : t(mode === "full" ? "s.confirm.cta.full" : "s.confirm.cta.prepay", { price: price(total, lang), prepay: price(prepay, lang) });

  const submit = () => {
    if (create.isPending || !name.trim()) return;
    create.mutate(
      { parts: parts.map((p) => ({ services: p.services, master: p.master, startAt: p.startAt })), name: name.trim(), payOnSite: !m.mustPrepay, idempotencyKey: key },
      {
        onSuccess: ({ bookings, payment }) => {
          const first = bookings[0];
          if (!first) return;
          const fixed = bookings.reduce((n, b) => n + b.totalMinor, 0);
          if (fixed !== total) toast("info", t("t.price_updated", { price: price(fixed, lang) }));
          queryClient.setQueryData(["visit", first.id], bookings);
          done.current = true;
          resetDraft();
          const paying = first.status === "pending_payment";
          forward(paying ? `/pay/${first.id}` : `/book/success/${first.id}`, { replace: true });
          if (paying && payment) openLink(payment.pageUrl);
        },
        onError: (err) =>
          refused(
            err,
            t,
            upcoming.data,
            () => {
              // Someone was faster: fresh timetables instead of a visit with a hole.
              toast("error", t("t.visit.taken"));
              done.current = true;
              back("/book/time");
              updateDraft({ parts: null, part: null });
            },
            submit,
          ),
      },
    );
  };

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.confirm.title")} />
        <div className="rounded-lg bg-tint p-[18px]">
          {several ? (
            <p className="t-title">{visitWhen(parts, tz, lang)}</p>
          ) : (
            <>
              <p className="t-body font-semibold">{dateLong(all.startAt, tz, lang)}</p>
              <BigRange startAt={all.startAt} endAt={all.endAt} tz={tz} />
            </>
          )}
          <p className="t-callout">{t(several ? "s.visit.several" : "s.visit.once", { masters: t.plural("s.home.masters", parts.length) })}</p>
        </div>

        <Card className="divide-y divide-border px-4">
          {parts.map((p) => {
            const master = shownMaster(s, p.services, p.master);
            const services = picked.filter((x) => p.services.includes(x.id));
            return (
              <VisitPartRow
                key={p.index}
                avatar={master ? <MasterAvatar salon={s} id={master.id} size={52} /> : <IconTile icon={UsersRound} size={52} />}
                startAt={p.startAt}
                endAt={p.endAt}
                tz={tz}
                withDate={several}
                services={servicesShort(services.map((x) => x.name[lang]))}
                note={`${master?.name ?? t("s.master.any")} · ${price(totals(services).priceMinor, lang)}`}
                right={
                  <button type="button" onClick={() => (openPart(p.index), back("/book/time"))} className="pressable t-callout -mr-3 flex h-11 shrink-0 items-center px-3 font-semibold text-accent">
                    {t("s.confirm.edit")}
                  </button>
                }
              />
            );
          })}
        </Card>
        <PriceAndRules s={s} total={total} prepay={prepay} forced={forced} firstAt={all.startAt} />
      </div>
      <MainButton text={cta} disabled={!name.trim()} progress={create.isPending} onClick={submit} />
    </Screen>
  );
}
