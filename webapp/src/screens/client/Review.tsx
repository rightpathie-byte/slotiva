// S-REVIEW (from «Оцінити» in S-MY, C-10): master avatar 64, 5 stars 40 px (tap = rating), comment field,
// MainButton «Надіслати». Optimistic: the «Оцінити» button disappears at once, comes back on an error.
import { Star } from "lucide-react";
import { useState } from "react";
import { useParams } from "wouter";
import { errorToast, useReview } from "../../api/mutations";
import { useMyBookings, useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { MainButton } from "../../components/MainButton";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TextArea } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { back } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Review() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const salon = useSalon();
  const past = useMyBookings("past");
  const review = useReview();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");

  const b = past.data?.find((x) => x.id === id);
  const master = salon.data?.masters.find((m) => m.id === b?.masterId);
  const masterIndex = salon.data && master ? salon.data.masters.indexOf(master) : 0;
  const goBack = () => back("/my");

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
      <div className="flex flex-col items-center gap-5 px-4 pb-6 pt-8 text-center">
        {b ? (
          <>
            <Avatar name={b.masterName} photo={master?.photo ?? null} size={64} index={masterIndex} />
            <h1 className="t-title max-w-[340px]">{t("s.review.title", { master: b.masterName })}</h1>
            <div className="flex gap-1" role="radiogroup">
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
                  className="pressable flex h-12 w-12 items-center justify-center"
                >
                  <Star size={40} strokeWidth={1.5} className={n <= stars ? "fill-star text-star" : "text-border-dashed"} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="w-full">
              <TextArea value={comment} maxLength={500} placeholder={t("s.review.comment")} onChange={(e) => setComment(e.target.value)} />
            </div>
          </>
        ) : (
          <>
            <Skeleton className="h-16 w-16 rounded-full" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-12 w-64" />
          </>
        )}
      </div>
      <MainButton text={t("s.review.send")} disabled={stars === 0 || !b} progress={review.isPending} onClick={send} />
    </Screen>
  );
}
