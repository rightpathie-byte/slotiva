// S-TIME (artboard B, C-04): «Крок 3 з 4 · {master}», title, «Найближчі вільні», month + «Увесь місяць»,
// 7-day strip (swipe for the next week), slots grouped Morning / Afternoon / Evening (3 per row), time-zone plaque
// when the device zone differs (E6). Above the MainButton: «services · duration — price».
import { CalendarX2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { SlotDto } from "../../../../shared/types";
import { diffDays, utcToLocal, weekday } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { errorToast, useRescheduleBooking } from "../../api/mutations";
import { useAvailability, useDaySlots, useMe, useMyBookings, useNearest, useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { toast } from "../../components/Toast";
import { DayStrip, type DayItem } from "../../components/DayStrip";
import { EmptyState } from "../../components/EmptyState";
import { MainButton } from "../../components/MainButton";
import { MonthSheet } from "../../components/MonthSheet";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { SlotsSkeleton, Skeleton } from "../../components/Skeleton";
import { QuickSlots, SlotChip } from "../../components/SlotChip";
import { Button } from "../../components/Button";
import { pickServices, servicesShort, totals } from "../../lib/booking";
import { resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateRange, dateShort, dateShortOf, dayCell, deviceTime, deviceTzDiffers, duration, monthTitle, price, slotLabel, time, timeRange, todayIn, tzCity } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

/** The API gives at most 31 days per request (availabilityQuerySchema). */
const MAX_DAYS = 31;

export function Time() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const draft = useDraft();
  const s = salon.data;
  const tz = s?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz);
  const horizon = Math.min(s?.rules.horizonDays ?? 30, MAX_DAYS);
  const resch = draft.reschedule !== null;
  const me = useMe();
  const upcoming = useMyBookings("upcoming", resch);
  const moving = resch ? upcoming.data?.find((b) => b.id === draft.reschedule) : undefined;
  const move = useRescheduleBooking();
  const [reschOpen, setReschOpen] = useState(false);
  const [alternatives, setAlternatives] = useState<SlotDto[] | null>(null);

  useEffect(() => updateDraft({ step: "/book/time" }), []);
  useEffect(() => {
    if (draft.services.length === 0) back("/book/services");
  }, [draft.services.length]);

  const avail = useAvailability(draft.services, draft.master, s ? today : null, horizon);
  const nearest = useNearest(draft.services, draft.master);
  const freeDays = useMemo(() => new Map(avail.data?.map((d) => [d.date, d.free]) ?? []), [avail.data]);
  const firstFree = avail.data?.find((d) => d.free > 0)?.date ?? null;

  // Selected day: the draft's, if still bookable; else the first day with free time.
  const date = draft.date && freeDays.get(draft.date) ? draft.date : avail.data ? firstFree : draft.date;
  useEffect(() => {
    if (avail.data && date !== draft.date) updateDraft({ date, startAt: null });
  }, [avail.data, date, draft.date]);

  const slots = useDaySlots(draft.services, draft.master, date);
  const [page, setPage] = useState(() => (date ? Math.max(0, Math.floor(diffDays(today, date) / 7)) : 0));
  const [monthOpen, setMonthOpen] = useState(false);
  useEffect(() => {
    if (date) setPage(Math.max(0, Math.floor(diffDays(today, date) / 7)));
  }, [date, today]);

  const goBack = () => {
    if (!resch) return back("/book/master");
    resetDraft();
    back("/my");
  };

  if (salon.error || avail.error) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={salon.error ?? avail.error} onRetry={() => (salon.error ? salon.refetch() : avail.refetch())} />
      </Screen>
    );
  }

  const allDays: DayItem[] = dateRange(today, horizon).map((d) => ({
    ...dayCell(d, lang),
    date: d,
    today: d === today,
    disabled: avail.data ? !freeDays.get(d) : false,
  }));
  const lastPage = Math.max(0, Math.ceil(allDays.length / 7) - 1);
  const week = allDays.slice(page * 7, page * 7 + 7);

  const masterName = draft.master === "any" ? t("s.master.any") : (s?.masters.find((m) => m.id === draft.master)?.name ?? "");
  const picked = s ? pickServices(s, draft.services) : [];
  const sum = totals(picked);

  const pickDay = (d: string) => {
    haptic.select();
    updateDraft({ date: d, startAt: null });
  };
  const pickSlot = (slot: SlotDto) => {
    haptic.select();
    updateDraft({ date: utcToLocal(slot.startAt, tz).date, startAt: slot.startAt });
  };

  const groups: { key: "morning" | "afternoon" | "evening"; label: string }[] = [
    { key: "morning", label: t("s.time.morning") },
    { key: "afternoon", label: t("s.time.afternoon") },
    { key: "evening", label: t("s.time.evening") },
  ];
  const daySlots = slots.data;
  const dayEmpty = daySlots && daySlots.morning.length + daySlots.afternoon.length + daySlots.evening.length === 0;
  const nextFree = date ? (avail.data?.find((d) => d.free > 0 && d.date > date)?.date ?? null) : null;
  const fullyBooked = avail.data && !firstFree;

  const summary = (
    <div className="flex items-center justify-between gap-3 t-footnote">
      <span className="flex min-w-0 text-text-muted">
        <span className="truncate">{servicesShort(picked.map((x) => x.name[lang]))}</span>
        <span className="shrink-0 whitespace-pre"> · {duration(sum.minutes, lang)}</span>
      </span>
      <span className="shrink-0 font-bold tnum">{price(sum.priceMinor, lang)}</span>
    </div>
  );

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <StepHeader label={resch ? masterName : `${t("s.step", { n: 3 })} · ${masterName}`} title={t(resch ? "s.time.title.resch" : "s.time.title")} />

        {deviceTzDiffers(tz) && (
          <p className="rounded-md bg-surface-soft px-4 py-3 t-footnote text-soft-text">{t("s.time.tz", { city: tzCity(tz, lang), local_time: deviceTime(lang) })}</p>
        )}

        {fullyBooked ? (
          <EmptyState icon={CalendarX2} text={t("s.time.full")} />
        ) : (
          <>
            {nearest.isPending ? (
              <div className="flex gap-2">
                <Skeleton className="h-10 w-36 rounded-full" />
                <Skeleton className="h-10 w-32 rounded-full" />
              </div>
            ) : (
              <QuickSlots
                title={t("s.time.nearest")}
                items={(nearest.data ?? []).map((x) => ({ key: x.startAt, label: slotLabel(x.startAt, tz, lang) }))}
                selected={draft.startAt}
                onPick={(key) => {
                  const slot = nearest.data?.find((x) => x.startAt === key);
                  if (slot) pickSlot(slot);
                }}
              />
            )}

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="t-title">{monthTitle(week[0]?.date ?? today, lang)}</span>
                <button type="button" onClick={() => setMonthOpen(true)} className="h-11 t-footnote font-semibold text-accent">
                  {t("s.time.month")}
                </button>
              </div>
              <motion.div
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.2}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -40 && page < lastPage) setPage(page + 1);
                  if (info.offset.x > 40 && page > 0) setPage(page - 1);
                }}
              >
                <DayStrip days={week} selected={date} onSelect={pickDay} loading={avail.isPending} />
              </motion.div>
            </div>

            {!date || slots.isPending ? (
              <SlotsSkeleton />
            ) : slots.error ? (
              <ScreenError error={slots.error} onRetry={() => slots.refetch()} />
            ) : dayEmpty ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-4">
                <p className="t-callout text-text-muted">
                  {nextFree ? t("s.time.day_empty", { date: dateShortOf(nextFree, lang) }) : t("s.time.full")}
                </p>
                {nextFree && (
                  <Button variant="soft" onClick={() => pickDay(nextFree)}>
                    {t("s.time.show", { date: dateShortOf(nextFree, lang) })}
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {groups.map((g) => {
                  const list = daySlots?.[g.key] ?? [];
                  if (list.length === 0) return null;
                  return (
                    <div key={g.key} className="flex flex-col gap-2">
                      <span className="t-footnote font-semibold text-text-muted">{g.label}</span>
                      <div className="grid grid-cols-3 gap-2">
                        {list.map((x) => (
                          <SlotChip key={x.startAt} label={time(x.startAt, tz, lang)} selected={draft.startAt === x.startAt} onClick={() => pickSlot(x)} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <MainButton
        text={draft.startAt ? t("s.time.next", { time: time(draft.startAt, tz, lang) }) : t("s.services.next")}
        disabled={!draft.startAt}
        summary={summary}
        onClick={() => {
          if (!draft.startAt) return;
          if (resch) setReschOpen(true);
          else forward(me.data?.hasPhone ? "/book/confirm" : "/book/contact");
        }}
      />

      {/* D-RESCH (F-C5): old → new time; a taken slot shows the nearest free ones (E1). */}
      <BottomSheet open={reschOpen} onClose={() => (setReschOpen(false), setAlternatives(null))} title={alternatives ? t("e1.title") : undefined}>
        {alternatives ? (
          <div className="flex flex-col gap-2">
            {alternatives.map((x) => (
              <SlotChip
                key={x.startAt}
                label={slotLabel(x.startAt, tz, lang)}
                selected={false}
                onClick={() => {
                  pickSlot(x);
                  setAlternatives(null);
                }}
              />
            ))}
            <Button variant="soft" block onClick={() => (setReschOpen(false), setAlternatives(null))}>
              {t("e1.other")}
            </Button>
          </div>
        ) : (
          moving &&
          draft.startAt && (
            <div className="flex flex-col gap-4">
              <p className="t-body">
                {t("d.resch.text", {
                  old_date: dateShort(moving.startAt, tz, lang),
                  old_time: time(moving.startAt, tz, lang),
                  new_date: dateShort(draft.startAt, tz, lang),
                  new_time: time(draft.startAt, tz, lang),
                })}
              </p>
              <div className="flex flex-col gap-2.5">
                <Button
                  size="lg"
                  block
                  loading={move.isPending}
                  onClick={() => {
                    const startAt = draft.startAt;
                    if (!startAt) return;
                    move.mutate(
                      { id: moving.id, startAt, durationMs: moving.endAt - moving.startAt },
                      {
                        onSuccess: (b) => {
                          setReschOpen(false);
                          toast("success", t("t.rescheduled", { date: dateShort(b.startAt, tz, lang), time_range: timeRange(b.startAt, b.endAt, tz, lang), master: b.masterName }));
                          resetDraft();
                          back("/my");
                        },
                        onError: (err) => {
                          haptic.error();
                          if (err instanceof ApiError && err.code === "SLOT_TAKEN") setAlternatives((err.details.alternatives as SlotDto[] | undefined) ?? []);
                          else {
                            setReschOpen(false);
                            errorToast(err);
                          }
                        },
                      },
                    );
                  }}
                >
                  {t("d.resch.cta", { new_time: time(draft.startAt, tz, lang) })}
                </Button>
                <Button size="lg" variant="soft" block onClick={() => setReschOpen(false)}>
                  {t("d.resch.keep")}
                </Button>
              </div>
            </div>
          )
        )}
      </BottomSheet>

      <MonthSheet
        open={monthOpen}
        onClose={() => setMonthOpen(false)}
        title={t("s.time.month")}
        days={allDays}
        selected={date}
        onSelect={pickDay}
        lang={lang}
        firstWeekday={weekday(today)}
      />
    </Screen>
  );
}
