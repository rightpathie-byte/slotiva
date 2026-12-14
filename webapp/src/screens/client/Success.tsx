// S-SUCCESS (F-C2): accent circle 0.6→1 (spring), the check draws itself (stroke-dashoffset 400 ms), text rises
// 200 ms (05-design §9), haptic success. «Готово!» display, date and time title, three buttons in a column.
import { motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { useParams } from "wouter";
import type { BookingDto } from "../../../../shared/types";
import { useMyBookings, useSalon } from "../../api/queries";
import { Button } from "../../components/Button";
import { Screen } from "../../components/Screen";
import { dateFull, time } from "../../lib/format";
import { jump } from "../../lib/nav";
import { queryClient } from "../../api/queries";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";

export function Success() {
  const t = useT();
  const lang = t.lang;
  const { id } = useParams<{ id: string }>();
  const salon = useSalon();
  const cached = queryClient.getQueryData<BookingDto>(["booking", id]);
  const upcoming = useMyBookings("upcoming", !cached);
  const booking = cached ?? upcoming.data?.find((b) => b.id === id);
  const reduce = useReducedMotion();

  useEffect(() => haptic.success(), []);

  const tz = salon.data?.timezone;
  const home = () => jump("/");

  return (
    <Screen onBack={home}>
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 pt-10 text-center">
        <motion.span
          className="flex h-24 w-24 items-center justify-center rounded-full bg-accent text-on-accent shadow-glow"
          initial={{ scale: reduce ? 1 : 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 260, damping: 16 }}
        >
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <motion.path
              d="M5 12.5l4.5 4.5L19 7.5"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: reduce ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reduce ? 0 : 0.4, delay: reduce ? 0 : 0.15 }}
            />
          </svg>
        </motion.span>
        <motion.div
          className="flex flex-col gap-2"
          initial={{ y: reduce ? 0 : 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.2, delay: reduce ? 0 : 0.35 }}
        >
          <h1 className="t-display">{t("s.success.title")}</h1>
          {booking && tz && <p className="t-title">{t("s.success.text", { date_full: dateFull(booking.startAt, tz, lang), time: time(booking.startAt, tz, lang) })}</p>}
        </motion.div>
        <div className="mt-4 flex w-full max-w-sm flex-col gap-2.5">
          {booking?.icsUrl && (
            <Button size="lg" block onClick={() => booking.icsUrl && openLink(booking.icsUrl)}>
              {t("s.success.calendar")}
            </Button>
          )}
          <Button size="lg" variant="soft" block onClick={() => jump("/my")}>
            {t("s.success.my")}
          </Button>
          <Button size="lg" variant="ghost" block onClick={home}>
            {t("s.success.home")}
          </Button>
        </div>
      </div>
    </Screen>
  );
}
