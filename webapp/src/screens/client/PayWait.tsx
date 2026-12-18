// S-PAY-WAIT (F-C3): the bank page is open outside, here we wait for the answer — every 3 s, and at once when the
// client comes back. Paid → S-SUCCESS; a failed try (E4) and the end of the hold are explained on the same screen.
import { CircleAlert, Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { ApiError } from "../../api/client";
import { errorToast, useCancelBooking, useOpenPayment, usePayOnsite } from "../../api/mutations";
import { keys, queryClient, useMe, useMyBookings, usePayment, useSalon } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { price } from "../../lib/format";
import { clockLeft, payStage, TEST_CARD } from "../../lib/payment";
import { jump } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { visitOf, visitWhen } from "../../lib/visit";
import { useT } from "../../texts";

/** Milliseconds left, counted down from the server's answer (the phone's clock may be wrong). */
function useCountdown(leftMs: number, answeredAt: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, leftMs - Math.max(0, now - answeredAt));
}

/** Where to pay in the demo (D-: no real money). */
export function DemoCard() {
  const t = useT();
  if (useMe().data?.mode !== "demo") return null;
  return <p className="t-footnote px-2 text-text-muted">{t("s.pay.demo", { test_card: TEST_CARD })}</p>;
}

export function PayWait() {
  const t = useT();
  const { id = "" } = useParams<{ id: string }>();
  const lang = t.lang;
  const tz = useSalon().data?.timezone;
  // One payment for all masters of the visit (decision 113).
  const visit = visitOf(useMyBookings("upcoming").data, id);
  const state = usePayment(id);
  const pay = useOpenPayment();
  const onsite = usePayOnsite();
  const cancel = useCancelBooking();
  const s = state.data;
  const left = useCountdown(s?.holdLeftMs ?? 0, state.dataUpdatedAt);
  const stage = s ? payStage(s) : null;

  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!stage || told.current === stage) return;
    told.current = stage;
    if (stage === "failed" || stage === "expired" || stage === "late") haptic.error();
    if (stage === "done" || stage === "expired" || stage === "late" || stage === "gone") queryClient.invalidateQueries({ queryKey: keys.bookings });
    if (stage === "done") jump(`/book/success/${id}`, { replace: true });
    if (stage === "gone") jump("/my", { replace: true });
  }, [stage, id]);

  // An old link: there is no such booking, so asking again would not help.
  const missing = !s && state.error instanceof ApiError && state.error.code === "NOT_FOUND";
  useEffect(() => {
    if (missing) jump("/my", { replace: true });
  }, [missing]);

  const toMy = () => jump("/my");
  const openPage = () =>
    s?.pageUrl ? openLink(s.pageUrl) : pay.mutate(id, { onSuccess: (r) => openLink(r.pageUrl), onError: (e) => errorToast(e) });
  const drop = () => cancel.mutate({ id, whole: visit.length > 1 }, { onSuccess: () => (toast("success", t("t.cancelled")), jump("/my", { replace: true })) });
  const payThere = () => onsite.mutate(id, { onSuccess: () => jump(`/book/success/${id}`, { replace: true }), onError: (e) => (errorToast(e), void state.refetch()) });

  if (state.error && !s) {
    return (
      <Screen onBack={toMy}>
        <ScreenError error={state.error} onRetry={() => state.refetch()} />
      </Screen>
    );
  }
  if (!s || stage === "done" || stage === "gone") {
    return (
      <Screen onBack={toMy}>
        <div className="flex flex-col gap-2.5 px-3 pt-3">
          <Skeleton className="h-44" />
          <Skeleton className="h-28" />
        </div>
      </Screen>
    );
  }

  const busy = cancel.isPending || onsite.isPending;
  if (stage === "expired" || stage === "late") {
    return (
      <Screen onBack={toMy}>
        <div className="px-3 pt-3" aria-live="polite">
          <Card>
            <EmptyState icon={Clock} text={t(stage === "late" ? "s.pay.late" : "s.pay.expired")} />
          </Card>
        </div>
        <MainButton text={t("s.pay.again")} onClick={() => jump(`/go/rebook_${id}`)} />
      </Screen>
    );
  }

  return (
    <Screen onBack={toMy}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-3">
        <div className="flex flex-col items-center gap-1 rounded-lg bg-tint px-4 py-6 text-center">
          <p className="t-callout font-semibold">{t("s.pay.held")}</p>
          <p className="tnum text-[60px] font-bold leading-[66px] tracking-[-0.02em]" role="timer">
            {clockLeft(left)}
          </p>
          {visit.length > 0 && tz && <p className="t-body">{visitWhen(visit, tz, lang)}</p>}
        </div>

        <div aria-live="polite">
          {stage === "failed" ? (
            <p className="t-body flex gap-3 rounded-lg bg-err-bg p-4 text-err-text">
              <CircleAlert size={22} className="shrink-0" aria-hidden="true" />
              {t("s.pay.fail", { mm: Math.max(1, Math.ceil(left / 60_000)) })}
            </p>
          ) : (
            <Card className="flex flex-col gap-1.5 px-4 py-5">
              <h1 className="text-[20px] font-bold leading-[25px]">{t("s.pay.title")}</h1>
              {visit.length > 0 && (
                <p className="t-body text-text-muted">
                  {t("s.pay.text", {
                    prepay: price(
                      visit.reduce((n, b) => n + b.prepayMinor, 0),
                      lang,
                    ),
                  })}
                </p>
              )}
            </Card>
          )}
        </div>

        {s.canPayOnsite && (
          <Button size="lg" variant="soft" block className="!text-accent" loading={onsite.isPending} disabled={busy} onClick={payThere}>
            {t("s.pay.onsite")}
          </Button>
        )}
        <DemoCard />
        <Button variant="plain" block loading={cancel.isPending} disabled={busy} onClick={drop}>
          {t("s.pay.cancel")}
        </Button>
      </div>
      <MainButton text={t(stage === "failed" ? "s.pay.retry" : "s.pay.back")} disabled={busy} progress={pay.isPending} onClick={openPage} />
    </Screen>
  );
}
