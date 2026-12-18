// S-REVIEW (from «Оцінити» in S-MY, C-10): master avatar 96, 5 stars 40 px (tap = rating), comment field,
// MainButton «Надіслати». Optimistic: the «Оцінити» button disappears at once, comes back on an error.
import { Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { errorToast, useReview } from "../../api/mutations";
import { useMe, useMyBookings, useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { Card } from "../../components/Card";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TextArea } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { bookingServices } from "../../lib/booking";
import { failed } from "../../lib/failed";
import { back, jump } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Review() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const salon = useSalon();
  const me = useMe();
  const past = useMyBookings("past");
  const review = useReview();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");

  const b = past.data?.find((x) => x.id === id);
  const master = salon.data?.masters.find((m) => m.id === b?.masterId);
  const masterIndex = salon.data && master ? salon.data.masters.indexOf(master) : 0;
  const goBack = () => back("/my");
  const bad = failed(past, me);

  // An old link: no such visit any more. The demo says why (its data is refreshed), a real salon just shows the list.
  const gone = !!past.data && !past.isFetching && !b;
  const demo = me.data?.mode === "demo";
  useEffect(() => {
    if (!gone || !me.data) return;
    if (demo) toast("info", t("t.not_found"));
    jump("/my", { replace: true });
  }, [gone, demo, !me.data]);

  const send = () => {
    if (!b || stars === 0 || review.isPending) return;
    const text = comment.trim();
    review.mutate(
      { id: b.id, rating: stars, comment: text || undefined },
      {
        onSuccess: () => {
          toast("success", t("t.review.thanks"));
          back("/my");
        },
        onError: (err) => {
          haptic.error();
          errorToast(err, send);
        },
      },
    );
  };

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-3">
        {b ? (
          <>
            <Card className="flex flex-col items-center gap-2 px-4 py-[22px] text-center">
              <Avatar name={b.masterName} photo={master?.photo ?? null} size={96} index={masterIndex} />
              <h1 className="mt-1 text-[26px] font-bold leading-[30px] tracking-[-0.02em]">{t("s.review.title")}</h1>
              <p className="t-body text-text-muted">
                {b.masterName} · {bookingServices(b, t.lang)}
              </p>
              <div className="mt-2 flex gap-0.5" role="radiogroup" aria-label={t("s.review.title")}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={stars === n}
                    aria-label={String(n)}
                    onClick={() => {
                      haptic.select();
                      setStars(n);
                    }}
                    className="pressable flex h-14 w-14 items-center justify-center"
                  >
                    <Star size={40} strokeWidth={1.6} className={n <= stars ? "fill-accent text-accent" : "text-text-muted"} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </Card>
            <TextArea value={comment} maxLength={500} placeholder={t("s.review.comment")} onChange={(e) => setComment(e.target.value)} />
          </>
        ) : bad ? (
          <ScreenError error={bad.error} onRetry={() => bad.refetch()} />
        ) : (
          <>
            <Skeleton className="h-72" />
            <Skeleton className="h-28" />
          </>
        )}
      </div>
      {b && <MainButton inPage text={t("s.review.send")} disabled={stars === 0} progress={review.isPending} onClick={send} />}
    </Screen>
  );
}
