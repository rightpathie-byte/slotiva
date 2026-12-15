// S-MY (F-C5, C-09): «Майбутні / Минулі» segment, booking cards with StatusBadge and their buttons, empty states.
// Cancel: D-CANCEL / D-CANCEL-LATE sheet → optimistic removal, rollback + toast on error.
// Reschedule: S-TIME in reschedule mode with the same services and master → D-RESCH there.
import { CalendarPlus, History } from "lucide-react";
import { useState } from "react";
import type { BookingDto, SalonDto } from "../../../../shared/types";
import { useCancelBooking } from "../../api/mutations";
import { useMyBookings, useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { TabBar } from "../../components/TabBar";
import { toast } from "../../components/Toast";
import { beforeDeadline, bookingServices, draftFromBooking } from "../../lib/booking";
import { resetDraft } from "../../lib/draft";
import { dateShort, price, time } from "../../lib/format";
import { forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

type Tab = "upcoming" | "past";
/** The tab survives a trip to S-TIME and back. */
let lastTab: Tab = "upcoming";

/** Prepayment that was actually paid: without it the booking would still wait for the payment. */
const paidDeposit = (b: BookingDto) => (b.status === "confirmed" || b.status === "pending_approval" ? b.prepayMinor : 0);

export function startReschedule(b: BookingDto, salon: SalonDto): void {
  resetDraft({ ...draftFromBooking(b, salon, "reschedule"), reschedule: b.id, step: "/book/time" });
  forward("/book/time");
}

export function startRebook(b: BookingDto, salon: SalonDto): void {
  const d = draftFromBooking(b, salon, "rebook");
  if (d.services.length === 0) {
    resetDraft();
    forward("/book/services");
    return;
  }
  resetDraft({ ...d, step: "/book/time" });
  forward("/book/time");
}

function BookingCard({ b, salon, onCancel }: { b: BookingDto; salon: SalonDto; onCancel: (b: BookingDto) => void }) {
  const t = useT();
  const lang = t.lang;
  const tz = salon.timezone;
  const upcoming = b.startAt > Date.now() && ["confirmed", "pending_payment", "pending_approval"].includes(b.status);
  const canRate = b.status === "completed" && !b.reviewed;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="t-headline tnum">
            {dateShort(b.startAt, tz, lang)}, {time(b.startAt, tz, lang)}
          </span>
          <span className="t-footnote line-clamp-2 text-text-muted">{bookingServices(b, lang)}</span>
          <span className="t-footnote truncate text-text-muted">
            {b.masterName} · <span className="tnum">{price(b.totalMinor, lang)}</span>
          </span>
        </div>
        <StatusBadge status={b.status} />
      </div>
      {upcoming && b.status === "pending_payment" && (
        <Button block onClick={() => forward(`/pay/${b.id}`)}>
          {t("s.pay.back")}
        </Button>
      )}
      {upcoming ? (
        <div className="flex gap-2">
          {beforeDeadline(b) && b.status !== "pending_payment" && (
            <Button variant="soft" className="flex-1" onClick={() => startReschedule(b, salon)}>
              {t("s.my.reschedule")}
            </Button>
          )}
          <Button variant="ghost" className="flex-1" onClick={() => onCancel(b)}>
            {t("s.my.cancel")}
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="soft" className="flex-1" onClick={() => startRebook(b, salon)}>
            {t("s.my.again")}
          </Button>
          {canRate && (
            <Button variant="ghost" className="flex-1" onClick={() => forward(`/review/${b.id}`)}>
              {t("s.my.rate")}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

export function MyBookings() {
  const t = useT();
  const lang = t.lang;
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (v: Tab) => {
    lastTab = v;
    setTabState(v);
  };
  const salon = useSalon();
  const list = useMyBookings(tab);
  const cancel = useCancelBooking();
  const [asking, setAsking] = useState<BookingDto | null>(null);

  const s = salon.data;
  const error = salon.error ?? list.error;

  const confirmCancel = () => {
    const b = asking;
    if (!b) return;
    setAsking(null);
    haptic.medium();
    cancel.mutate(b.id, {
      onSuccess: (r) => toast("success", r.refundMinor > 0 ? t("t.cancelled.refund", { prepay: price(r.refundMinor, lang) }) : t("t.cancelled")),
    });
  };

  // An unpaid booking is never cancelled «late» (decision 78).
  const late = asking ? !beforeDeadline(asking) && asking.status !== "pending_payment" : false;
  const deposit = asking ? paidDeposit(asking) : 0;
  const n = s?.rules.cancelDeadlineH ?? 0;
  const cancelText = !asking || !s
    ? ""
    : late
      ? deposit > 0
        ? t("d.cancel.late", { N: n, prepay: price(deposit, lang) })
        : t("d.cancel.late.free", { N: n })
      : t("d.cancel.text", { date: dateShort(asking.startAt, s.timezone, lang), time: time(asking.startAt, s.timezone, lang) });

  return (
    <Screen>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <h1 className="t-display">{t("tab.my")}</h1>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "upcoming", label: t("s.my.upcoming") },
            { value: "past", label: t("s.my.past") },
          ]}
        />
        {error ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : list.refetch())} />
        ) : !s || !list.data ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-36 w-full rounded-lg" />
            <Skeleton className="h-36 w-full rounded-lg" />
          </div>
        ) : list.data.length === 0 ? (
          tab === "upcoming" ? (
            <EmptyState
              icon={CalendarPlus}
              text={t("s.my.empty")}
              action={{
                label: t("s.my.empty.cta"),
                onClick: () => {
                  resetDraft();
                  forward("/book/services");
                },
              }}
            />
          ) : (
            <EmptyState icon={History} text={t("s.my.empty.past")} />
          )
        ) : (
          <div className="flex flex-col gap-3">
            {list.data.map((b) => (
              <BookingCard key={b.id} b={b} salon={s} onCancel={setAsking} />
            ))}
          </div>
        )}
      </div>

      <BottomSheet open={asking !== null} onClose={() => setAsking(null)}>
        <div className="flex flex-col gap-4">
          <p className="t-body">{cancelText}</p>
          {!late && deposit > 0 && <p className="t-footnote text-text-muted">{t("d.cancel.refund", { prepay: price(deposit, lang) })}</p>}
          <div className="flex flex-col gap-2.5">
            <Button size="lg" variant="danger" block onClick={confirmCancel}>
              {t("d.cancel.cta")}
            </Button>
            <Button size="lg" variant="soft" block onClick={() => setAsking(null)}>
              {t("d.cancel.keep")}
            </Button>
          </div>
        </div>
      </BottomSheet>
      <TabBar />
    </Screen>
  );
}
