// S-PAY-WAIT (F-C3): the bank page is open outside, here we wait for the answer — every 3 s, and at once when the
// client comes back. Paid → S-SUCCESS; a failed try (E4) and the end of the hold are explained on the same screen.
import { CircleAlert, Clock, CreditCard, type LucideIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { errorToast, useCancelBooking, useOpenPayment, usePayOnsite } from "../../api/mutations";
import { keys, queryClient, useMe, usePayment } from "../../api/queries";
import { Button } from "../../components/Button";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { clockLeft, payStage, TEST_CARD } from "../../lib/payment";
import { jump } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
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
  return <p className="t-footnote w-full rounded-md bg-surface-soft px-4 py-3 text-soft-text">{t("s.pay.demo", { test_card: TEST_CARD })}</p>;
}

export function PayWait() {
  const t = useT();
  const { id = "" } = useParams<{ id: string }>();
  const reduce = useReducedMotion();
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

  const toMy = () => jump("/my");
  const openPage = () =>
    s?.pageUrl ? openLink(s.pageUrl) : pay.mutate(id, { onSuccess: (r) => openLink(r.pageUrl), onError: (e) => errorToast(e) });
  const drop = () => cancel.mutate(id, { onSuccess: () => (toast("success", t("t.cancelled")), jump("/my", { replace: true })) });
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
        <div className="flex flex-col items-center gap-5 px-6 pt-24">
          <Skeleton className="h-24 w-24 rounded-full" />
          <Skeleton className="h-9 w-2/3" />
        </div>
      </Screen>
    );
  }

  const over = stage === "expired" || stage === "late";
  const Icon: LucideIcon = over ? Clock : stage === "failed" ? CircleAlert : CreditCard;
  const busy = cancel.isPending || onsite.isPending;
  return (
    <Screen onBack={toMy} switcher={false}>
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 pb-6 pt-10 text-center">
        <motion.span
          className="flex h-24 w-24 items-center justify-center rounded-full bg-surface-soft text-soft-text"
          animate={stage === "waiting" && !reduce ? { scale: [1, 1.06, 1] } : { scale: 1 }}
          transition={stage === "waiting" && !reduce ? { duration: 1.8, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
        >
          <Icon size={40} strokeWidth={1.75} aria-hidden="true" />
        </motion.span>

        <div className="flex flex-col items-center gap-3" aria-live="polite">
          {stage === "waiting" && <h1 className="t-display">{t("s.pay.title")}</h1>}
          {!over && <p className="t-title tnum" aria-hidden="true">{clockLeft(left)}</p>}
          <p className="t-body max-w-[320px] text-text-muted">
            {stage === "waiting"
              ? t("s.pay.text", { time: clockLeft(left) })
              : stage === "failed"
                ? t("s.pay.fail", { mm: Math.max(1, Math.ceil(left / 60_000)) })
                : t(stage === "late" ? "s.pay.late" : "s.pay.expired")}
          </p>
        </div>

        <div className="mt-2 flex w-full max-w-sm flex-col gap-2.5">
          {over ? (
            <Button size="lg" block onClick={() => jump(`/go/rebook_${id}`)}>
              {t("s.pay.again")}
            </Button>
          ) : (
            <>
              <Button size="lg" block loading={pay.isPending} disabled={busy} onClick={openPage}>
                {t(stage === "failed" ? "s.pay.retry" : "s.pay.back")}
              </Button>
              {s.canPayOnsite && (
                <Button size="lg" variant="soft" block loading={onsite.isPending} disabled={busy} onClick={payThere}>
                  {t("s.pay.onsite")}
                </Button>
              )}
              <Button size="lg" variant="ghost" block loading={cancel.isPending} disabled={busy} onClick={drop}>
                {t("s.pay.cancel")}
              </Button>
            </>
          )}
        </div>
        {!over && <DemoCard />}
      </div>
    </Screen>
  );
}
