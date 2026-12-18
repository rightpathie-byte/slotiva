// S-SUCCESS (F-C2): accent circle 0.6→1 (spring), the check draws itself (stroke-dashoffset 400 ms), the card rises
// 200 ms (05-design §9), haptic success. Everything about the visit on one card; MainButton «Мої записи».
import { Bell, CalendarPlus, MapPin, Navigation } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { useParams } from "wouter";
import type { BookingDto } from "../../../../shared/types";
import { queryClient, useMyBookings, useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { InfoRow } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { BigRange, MasterAvatar, VisitPartRow } from "../../components/VisitParts";
import { bookingServices, mapsUrl } from "../../lib/booking";
import { dateLong, duration, price } from "../../lib/format";
import { failed } from "../../lib/failed";
import { jump } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { days, span, visitOf, visitWhen } from "../../lib/visit";
import { useT } from "../../texts";

const HOUR_MS = 3_600_000;

export function Success() {
  const t = useT();
  const lang = t.lang;
  const { id } = useParams<{ id: string }>();
  const salon = useSalon();
  const one = queryClient.getQueryData<BookingDto>(["booking", id]);
  // All masters of the visit (decision 113); a single booking is a visit of one.
  const cached = queryClient.getQueryData<BookingDto[]>(["visit", id]) ?? (one && !one.groupId ? [one] : undefined);
  const upcoming = useMyBookings("upcoming", !cached);
  const visit = cached ?? (upcoming.data ? visitOf(upcoming.data, id ?? "") : undefined);
  const b = visit?.[0];
  const reduce = useReducedMotion();

  useEffect(() => haptic.success(), []);
  // The page was reloaded and the booking is gone by now: the list of bookings is the answer, not an endless skeleton.
  const gone = !!upcoming.data && !upcoming.isFetching && !b;
  useEffect(() => {
    if (gone) jump("/my", { replace: true });
  }, [gone]);

  const s = salon.data;
  const bad = failed(salon, upcoming);
  const home = () => jump("/");
  const route = s ? mapsUrl(s) : null;
  const left = b ? b.startAt - Date.now() : 0;

  return (
    <Screen onBack={home}>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-4">
        <div className="flex flex-col gap-3 px-2 pb-1">
          <motion.span
            className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-accent text-on-accent"
            initial={{ scale: reduce ? 1 : 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 260, damping: 16 }}
          >
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <motion.path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: reduce ? 1 : 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reduce ? 0 : 0.4, delay: reduce ? 0 : 0.15 }}
              />
            </svg>
          </motion.span>
          <h1 className="text-[34px] font-bold leading-[38px] tracking-[-0.02em]">{t(b?.status === "pending_approval" ? "s.success.pending" : "s.success.title")}</h1>
        </div>

        {visit && b && s ? (
          <motion.div className="flex flex-col gap-2.5" initial={{ y: reduce ? 0 : 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: reduce ? 0.15 : 0.2, delay: reduce ? 0 : 0.35 }}>
            <Card className="flex flex-col gap-3 p-4">
              {days(visit, s.timezone).length > 1 ? (
                <p className="t-title">{visitWhen(visit, s.timezone, lang)}</p>
              ) : (
                <div>
                  <p className="t-body text-text-muted">{dateLong(b.startAt, s.timezone, lang)}</p>
                  <BigRange {...span(visit)} tz={s.timezone} />
                </div>
              )}
              {visit.length > 1 ? (
                <div className="-mb-3 divide-y divide-border border-t border-border">
                  {visit.map((x) => (
                    <VisitPartRow
                      key={x.id}
                      avatar={<MasterAvatar salon={s} id={x.masterId} name={x.masterName} size={48} />}
                      startAt={x.startAt}
                      endAt={x.endAt}
                      tz={s.timezone}
                      withDate={days(visit, s.timezone).length > 1}
                      services={bookingServices(x, lang)}
                      note={`${x.masterName} · ${price(x.totalMinor, lang)}`}
                    />
                  ))}
                </div>
              ) : (
              <InfoRow
                className="border-t border-border pt-3"
                left={<Avatar name={b.masterName} photo={s.masters.find((m) => m.id === b.masterId)?.photo ?? null} size={48} index={Math.max(0, s.masters.findIndex((m) => m.id === b.masterId))} />}
                value={bookingServices(b, lang)}
                note={`${b.masterName} · ${duration((b.endAt - b.startAt) / 60_000, lang)} · ${price(b.totalMinor, lang)}`}
              />
              )}
              {s.address && <InfoRow className="border-t border-border pt-3" left={<IconTile icon={MapPin} />} value={s.address[lang]} />}
              {(b.icsUrl || route) && (
                <div className="flex gap-2">
                  {b.icsUrl && (
                    <Button variant="soft" className="min-w-0 flex-1 !px-2" icon={<CalendarPlus size={18} aria-hidden="true" />} onClick={() => b.icsUrl && openLink(b.icsUrl)}>
                      {t("s.success.calendar")}
                    </Button>
                  )}
                  {route && (
                    <Button variant="soft" className="min-w-0 flex-1 !px-2" icon={<Navigation size={18} aria-hidden="true" />} onClick={() => openLink(route)}>
                      {t("s.home.directions")}
                    </Button>
                  )}
                </div>
              )}
            </Card>
            {left > 2 * HOUR_MS && (
              <p className="t-callout flex items-center gap-3 rounded-lg bg-tint px-4 py-3.5">
                <Bell size={22} className="shrink-0 text-tint-accent" aria-hidden="true" />
                {t(left > 24 * HOUR_MS ? "s.success.remind" : "s.success.remind.soon")}
              </p>
            )}
          </motion.div>
        ) : bad ? (
          <ScreenError error={bad.error} onRetry={() => bad.refetch()} />
        ) : (
          <Skeleton className="h-72" />
        )}
        <Button variant="plain" block onClick={home}>
          {t("s.success.home")}
        </Button>
      </div>
      <MainButton text={t("s.success.my")} onClick={() => jump("/my")} />
    </Screen>
  );
}
