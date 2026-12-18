// S-PLANS (decision 113): the chosen services are done by different masters, so the bot offers ready-made timetables —
// the soonest with the least waiting first. «Обрати самостійно» leads to a time for each master (S-PARTS). Also the way to
// move such a visit as a whole.
import { UserX, UsersRound } from "lucide-react";
import { useState } from "react";
import type { PlanDto } from "../../../../shared/types";
import { useMe, useMyBookings, usePlans, useSalon } from "../../api/queries";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Chevron } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { PlanCard } from "../../components/PlanCard";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { Summary } from "../../components/Summary";
import { bookingServices, pickServices, servicesShort, totals } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { price, slotPhrase, time } from "../../lib/format";
import { failed } from "../../lib/failed";
import { back, forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { days, emptyParts, partsOfPlan, span, visitOf } from "../../lib/visit";
import { useT } from "../../texts";
import { MoveVisitSheet } from "./MoveVisitSheet";

export function Plans() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const draft = useDraft();
  const upcoming = useMyBookings("upcoming", draft.visit !== null);
  const moving = draft.visit ? visitOf(upcoming.data, draft.visit) : [];
  const plans = usePlans(draft.visit ? { visit: draft.visit } : { services: draft.services.join(",") });
  const [at, setAt] = useState(0);
  const [asking, setAsking] = useState(false);

  const leave = () => {
    if (!draft.visit) return back("/book/services");
    back("/my");
    resetDraft();
  };
  const bad = failed(salon, plans);
  if (bad) {
    return (
      <Screen onBack={leave}>
        <ScreenError error={bad.error} onRetry={() => bad.refetch()} />
      </Screen>
    );
  }

  const s = salon.data;
  const list = plans.data;
  const plan = list?.[Math.min(at, list.length - 1)];
  const picked = s ? pickServices(s, draft.services) : [];
  const count = draft.visit ? moving.reduce((n, b) => n + b.items.length, 0) : picked.length;
  const total = draft.visit ? moving.reduce((n, b) => n + b.totalMinor, 0) : totals(picked).priceMinor;
  const masters = plan ? new Set(plan.parts.map((p) => p.masterId)).size : 0;
  const nameOf = (x: PlanDto["parts"][number]) => {
    const b = moving.find((m) => m.id === x.bookingId);
    return b ? bookingServices(b, lang) : servicesShort(picked.filter((y) => x.services.includes(y.id)).map((y) => y.name[lang]));
  };

  const next = () => {
    if (!plan) return;
    updateDraft({ parts: partsOfPlan(plan), part: null, startAt: plan.parts[0]?.startAt ?? null });
    if (draft.visit) setAsking(true);
    else forward(me.data?.hasPhone ? "/book/confirm" : "/book/contact");
  };
  const byHand = () => {
    if (!s) return;
    const parts = draft.visit
      ? moving.map((b) => ({ bookingId: b.id, services: b.items.map((i) => i.serviceId), master: b.masterId, startAt: b.startAt }))
      : // Came back half-way: the times already picked stay.
        draft.parts?.some((p) => p.startAt === null)
        ? draft.parts
        : emptyParts(s, draft.services);
    updateDraft({ parts, part: null });
    forward("/book/parts");
  };

  return (
    <Screen onBack={leave}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t(draft.visit ? "s.time.title.resch" : "s.plans.title")} />
        {!s || !list ? (
          <>
            <Skeleton className="h-[76px]" />
            <Skeleton className="h-[230px]" />
            <Skeleton className="h-[230px]" />
          </>
        ) : (
          <>
            {list.length > 0 ? (
              <div className="flex items-center gap-3.5 rounded-lg bg-tint px-4 py-3.5">
                <UsersRound size={26} className="shrink-0 text-tint-accent" aria-hidden="true" />
                <p className="flex min-w-0 flex-col">
                  <span className="t-body font-semibold">{t(masters > 2 ? "s.plans.who.3" : "s.plans.who.2")}</span>
                  <span className="t-callout">{t("s.plans.ready")}</span>
                </p>
              </div>
            ) : (
              <Card>
                <EmptyState icon={UserX} text={t("s.plans.none")} />
              </Card>
            )}
            <div role="radiogroup" aria-label={t("s.plans.title")} className="flex flex-col gap-2.5">
              {list.map((p, i) => (
                <PlanCard
                  key={p.parts.map((x) => x.startAt).join()}
                  plan={p}
                  salon={s}
                  nameOf={nameOf}
                  selected={p === plan}
                  onPick={() => {
                    haptic.select();
                    setAt(i);
                  }}
                />
              ))}
            </div>
            <button type="button" onClick={byHand} className="pressable flex min-h-[68px] items-center gap-3 rounded-lg bg-surface px-4 py-3 text-left">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-headline">{t("s.plans.hand")}</span>
                <span className="t-callout text-text-muted">{t("s.plans.hand.text")}</span>
              </span>
              <Chevron />
            </button>
          </>
        )}
      </div>

      {/* The native button lies over a sheet: no two big buttons at once. */}
      {plan && s && !asking && (
        <MainButton
          text={t("s.services.next.count", { count: slotPhrase(plan.parts[0]?.startAt ?? 0, s.timezone, lang) })}
          summary={
            <Summary
              left={t.plural("s.services.count", count)}
              tail={days(plan.parts, s.timezone).length === 1 ? t("s.time.until", { time: time(span(plan.parts).endAt, s.timezone, lang) }) : ""}
              price={price(total, lang)}
            />
          }
          onClick={next}
        />
      )}
      {s && <MoveVisitSheet open={asking} onClose={() => setAsking(false)} salon={s} moving={moving} />}
    </Screen>
  );
}
