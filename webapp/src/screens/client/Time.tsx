// S-TIME (C-04, decision 104): who (a card, «Змінити» opens the master sheet), three suggested times, the days as bars
// and the day's times. The earliest time is chosen at once, so a hurried client only taps «Далі». Also the reschedule
// screen (F-C5): the same without the choice of a master, ends with D-RESCH.
import { CalendarDays, CalendarX2, UserX, UsersRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { SlotDto } from "../../../../shared/types";
import { addDays, diffDays, utcToLocal } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { errorToast, useRescheduleBooking } from "../../api/mutations";
import { useAvailability, useDaySlots, useMe, useMyBookings, useSalon, useTips } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { DayBars, type DayItem } from "../../components/DayBars";
import { EmptyState } from "../../components/EmptyState";
import { IconTile } from "../../components/IconTile";
import { InfoRow } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { MasterSheet } from "../../components/MasterSheet";
import { MonthSheet } from "../../components/MonthSheet";
import { MasterNote } from "../../components/Rating";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { SlotsSkeleton, Skeleton } from "../../components/Skeleton";
import { QuickSlots, SlotChip } from "../../components/SlotChip";
import { Summary } from "../../components/Summary";
import { toast } from "../../components/Toast";
import { bookingServices, mastersFor, pickServices, servicesShort, shownMaster, totals } from "../../lib/booking";
import { closePart, getDraft, resetDraft, updateDraft, useDraft } from "../../lib/draft";
import { dateRange, dateShort, dateShortOf, dayCell, dayWord, deviceTime, deviceTzDiffers, price, slotLabel, slotPhrase, time, timeRange, todayIn, tzCity } from "../../lib/format";
import { failed } from "../../lib/failed";
import { back, forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { meets, needsSplit, partMs } from "../../lib/visit";
import { useT } from "../../texts";
import { Plans } from "./Plans";

/** The API gives at most 31 days per request (availabilityQuerySchema). */
const MAX_DAYS = 31;
const BARS = 6;
/** Above this the day's times are split into morning / afternoon / evening. */
const GROUP_FROM = 12;

/** The services need several masters → timetables (S-PLANS); one part of such a visit, or one master → this screen. */
export function Time() {
  const draft = useDraft();
  const s = useSalon().data;
  const part = draft.part !== null && !!draft.parts?.[draft.part];
  if (!part && (draft.visit !== null || (s && draft.reschedule === null && needsSplit(s, draft.services)))) return <Plans />;
  return <OneTime key={part ? draft.part : "one"} />;
}

function OneTime() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const draft = useDraft();
  const s = salon.data;
  const tz = s?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz);
  const horizon = Math.min(s?.rules.horizonDays ?? 30, MAX_DAYS);
  const resch = draft.reschedule !== null;
  const part = draft.part !== null ? draft.parts?.[draft.part] : undefined;
  const services = part?.services ?? draft.services;
  const me = useMe();
  const upcoming = useMyBookings("upcoming", resch || draft.visit !== null);
  const moving = upcoming.data?.find((b) => b.id === (part ? part.bookingId : draft.reschedule));
  const move = useRescheduleBooking();
  const [reschOpen, setReschOpen] = useState(false);
  const [alternatives, setAlternatives] = useState<SlotDto[] | null>(null);
  const [masterOpen, setMasterOpen] = useState(false);
  const [monthOpen, setMonthOpen] = useState(false);

  useEffect(() => updateDraft({ step: "/book/time" }), []);
  useEffect(() => {
    if (services.length === 0) back("/book/services");
  }, [services.length]);

  const masters = s ? mastersFor(s, services) : [];
  const nobody = !!s && !resch && services.length > 0 && masters.length === 0;
  const asked = s && !nobody ? today : null;
  // Its own old time is not taken: moving by a quarter of an hour is as good as any.
  const movedId = part ? part.bookingId : draft.reschedule;
  const own = movedId ? { id: movedId, whole: draft.visit !== null } : null;
  const avail = useAvailability(services, draft.master, asked, horizon, own);
  const suggested = useTips(services, draft.master, tz, asked, horizon, own);
  // The client's other masters of the same visit: no one can be in two places at once.
  const lengthMs = moving ? moving.endAt - moving.startAt : totals(s ? pickServices(s, services) : []).minutes * 60_000;
  const others = part
    ? (draft.parts ?? []).flatMap((p, i) => (i === draft.part || !p.startAt ? [] : [{ startAt: p.startAt, endAt: p.startAt + partMs(p, s?.services ?? [], upcoming.data ?? []) }]))
    : moving?.groupId
      ? (upcoming.data ?? []).filter((b) => b.groupId === moving.groupId && b.id !== moving.id)
      : [];
  const open = (x: { startAt: number }) => !(resch && x.startAt === moving?.startAt) && !others.some((o) => meets(o, { startAt: x.startAt, endAt: x.startAt + lengthMs }));
  const tips = suggested?.filter((x) => open(x.slot)) ?? null;
  const freeDays = useMemo(() => new Map(avail.data?.map((d) => [d.date, d.free]) ?? []), [avail.data]);
  const maxFree = Math.max(1, ...freeDays.values());
  const firstFree = avail.data?.find((d) => d.free > 0)?.date ?? null;

  // Selected day: the draft's, if still bookable; else the first day with free time. A part of a visit opened again
  // («Змінити») comes with its time only.
  const wanted = draft.date ?? (draft.startAt ? utcToLocal(draft.startAt, tz).date : null);
  const date = wanted && freeDays.get(wanted) ? wanted : avail.data ? firstFree : wanted;
  useEffect(() => {
    if (avail.data && date !== draft.date) updateDraft({ date, ...(date === wanted ? {} : { startAt: null }) });
  }, [avail.data, date, draft.date, wanted]);

  // First arrival (or another master): the earliest time is ready to go. A day picked by hand stays without a time.
  // A reschedule never starts with a time nobody chose.
  const [touched, setTouched] = useState(false);
  const earliest = tips?.[0]?.slot.startAt;
  useEffect(() => {
    if (resch || touched || !earliest || getDraft().startAt) return;
    updateDraft({ date: utcToLocal(earliest, tz).date, startAt: earliest });
  }, [earliest, resch, touched, tz]);

  const slots = useDaySlots(services, draft.master, nobody ? null : date, own);

  // Six bars from the first free day; they move along when the chosen day is outside.
  const [from, setFrom] = useState<string | null>(null);
  const lastFrom = addDays(today, Math.max(0, horizon - BARS));
  const clamp = (d: string) => (d < today ? today : d > lastFrom ? lastFrom : d);
  const start = clamp(from ?? firstFree ?? today);
  useEffect(() => {
    if (firstFree && date && (diffDays(start, date) < 0 || diffDays(start, date) >= BARS)) setFrom(date);
  }, [date, firstFree]); // eslint-disable-line react-hooks/exhaustive-deps

  const goBack = () => {
    if (part) return back(closePart(false) && !draft.visit ? "/book/confirm" : "/book/parts");
    if (!resch) return back("/book/services");
    resetDraft();
    back("/my");
  };

  // Nobody does all of these together (C-03): the only way out is to change the services.
  if (nobody) {
    return (
      <Screen onBack={goBack}>
        <div className="px-3 pt-3">
          <Card>
            <EmptyState icon={UserX} text={t("s.master.empty")} action={{ label: t("s.master.empty.cta"), onClick: goBack }} />
          </Card>
        </div>
      </Screen>
    );
  }

  const bad = failed(salon, avail);
  if (bad) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={bad.error} onRetry={() => bad.refetch()} />
      </Screen>
    );
  }

  const items = (dates: string[]): DayItem[] => dates.map((d) => ({ ...dayCell(d, lang), date: d, free: avail.data ? (freeDays.get(d) ?? 0) : null }));
  const master = s ? shownMaster(s, services, draft.master) : null;
  const indexOf = (id: string) => Math.max(0, s?.masters.findIndex((m) => m.id === id) ?? 0);
  const picked = s ? pickServices(s, services) : [];
  const sum = totals(picked);

  const pickDay = (d: string) => {
    haptic.select();
    setTouched(true);
    updateDraft({ date: d, startAt: null });
  };
  const pickSlot = (slot: SlotDto) => {
    haptic.select();
    setTouched(true);
    updateDraft({ date: utcToLocal(slot.startAt, tz).date, startAt: slot.startAt });
  };
  const pickMaster = (id: string) => {
    if (id === draft.master) return;
    setTouched(false);
    setFrom(null);
    updateDraft({ master: id, date: null, startAt: null });
  };

  const day = slots.data;
  const groups = [
    { key: "morning", label: t("s.time.morning"), list: (day?.morning ?? []).filter(open) },
    { key: "afternoon", label: t("s.time.afternoon"), list: (day?.afternoon ?? []).filter(open) },
    { key: "evening", label: t("s.time.evening"), list: (day?.evening ?? []).filter(open) },
  ].filter((g) => g.list.length > 0);
  const total = groups.reduce((n, g) => n + g.list.length, 0);
  const nextFree = date ? (avail.data?.find((d) => d.free > 0 && d.date > date)?.date ?? null) : null;
  const fullyBooked = avail.data && !firstFree;
  const chips = (list: SlotDto[]) => (
    <div className="grid grid-cols-4 gap-2">
      {list.map((x) => (
        <SlotChip key={x.startAt} label={time(x.startAt, tz, lang)} selected={draft.startAt === x.startAt} onClick={() => pickSlot(x)} />
      ))}
    </div>
  );
  const ahead = date ? diffDays(today, date) : null;
  const dayTitle = !date ? "" : ahead === 0 ? t("rel.today") : ahead === 1 ? t("rel.tomorrow") : dateShortOf(date, lang);
  const canChange = !resch && masters.length > 1;

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t(resch ? "s.time.title.resch" : "s.time.title")} />

        {!s ? (
          <Skeleton className="h-16" />
        ) : (
          <button type="button" disabled={!canChange} onClick={() => setMasterOpen(true)} className={`rounded-lg bg-surface px-4 py-2.5 ${canChange ? "pressable" : ""}`}>
            <InfoRow
              left={master ? <Avatar name={master.name} photo={master.photo} size={44} index={indexOf(master.id)} /> : <IconTile icon={UsersRound} size={44} />}
              value={master?.name ?? t("s.master.any")}
              note={master ? <MasterNote title={master.title[lang]} rating={master.rating} /> : t("s.master.any.text")}
              right={canChange && <span className="t-callout shrink-0 font-semibold text-accent">{t("s.confirm.edit")}</span>}
            />
          </button>
        )}

        {deviceTzDiffers(tz) && <p className="t-footnote rounded-lg bg-tint px-4 py-3">{t("s.time.tz", { city: tzCity(tz, lang), local_time: deviceTime(lang) })}</p>}

        {fullyBooked ? (
          <Card>
            <EmptyState icon={CalendarX2} text={t("s.time.full")} />
          </Card>
        ) : (
          <>
            {tips === null ? (
              <Skeleton className="h-[88px]" />
            ) : (
              <QuickSlots
                items={tips.map(({ kind, slot }) => ({ key: slot.startAt, title: t(`s.time.tip.${kind}`), time: time(slot.startAt, tz, lang), day: dayWord(slot.startAt, tz, lang) }))}
                selected={draft.startAt}
                onPick={(key) => {
                  const tip = tips.find((x) => x.slot.startAt === key);
                  if (tip) pickSlot(tip.slot);
                }}
              />
            )}

            <Card className="px-4 pb-4 pt-2">
              <h2 className="t-headline pt-2">{t("s.time.other")}</h2>
              <p className="t-footnote text-text-muted">{t("s.time.bars")}</p>
              <DayBars days={items(dateRange(start, Math.min(BARS, horizon)))} max={maxFree} selected={date} onSelect={pickDay} />
              <Button variant="soft" block className="mt-3 !text-accent" icon={<CalendarDays size={18} aria-hidden="true" />} onClick={() => setMonthOpen(true)}>
                {t("s.time.month")}
              </Button>
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                <h3 className="t-callout font-bold">{dayTitle}</h3>
                {!date || slots.isPending ? (
                  <SlotsSkeleton />
                ) : slots.error && !slots.data ? (
                  <ScreenError error={slots.error} onRetry={() => slots.refetch()} />
                ) : total === 0 ? (
                  <>
                    <p className="t-callout text-text-muted">{nextFree ? t("s.time.day_empty", { date: dateShortOf(nextFree, lang) }) : t("s.time.full")}</p>
                    {nextFree && (
                      <Button variant="soft" onClick={() => pickDay(nextFree)}>
                        {t("s.time.show", { date: dateShortOf(nextFree, lang) })}
                      </Button>
                    )}
                  </>
                ) : total <= GROUP_FROM ? (
                  chips(groups.flatMap((g) => g.list))
                ) : (
                  groups.map((g) => (
                    <div key={g.key} className="flex flex-col gap-1.5 pb-1">
                      <span className="t-footnote text-text-muted">{g.label}</span>
                      {chips(g.list)}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </>
        )}
      </div>

      {/* The native button lies over a sheet: no two big buttons at once. */}
      {!(masterOpen || monthOpen || reschOpen) && (
        <MainButton
          text={draft.startAt ? t("s.services.next.count", { count: slotPhrase(draft.startAt, tz, lang) }) : t("s.services.next")}
          disabled={!draft.startAt}
          summary={
            picked.length > 0 ? (
              <Summary
                left={moving ? bookingServices(moving, lang) : servicesShort(picked.map((x) => x.name[lang]))}
                tail={draft.startAt ? t("s.time.until", { time: time(draft.startAt + lengthMs, tz, lang) }) : ""}
                price={price(moving?.totalMinor ?? sum.priceMinor, lang)}
              />
            ) : undefined
          }
          onClick={() => {
            if (!draft.startAt) return;
            if (part) {
              const ready = closePart(true);
              back(!ready || draft.visit ? "/book/parts" : me.data?.hasPhone ? "/book/confirm" : "/book/contact");
            } else if (resch) setReschOpen(true);
            else forward(me.data?.hasPhone ? "/book/confirm" : "/book/contact");
          }}
        />
      )}

      <MasterSheet open={masterOpen} onClose={() => setMasterOpen(false)} masters={masters} indexOf={indexOf} selected={draft.master} onPick={pickMaster} />

      {/* D-RESCH (F-C5): old → new time; a taken slot shows the nearest free ones (E1). */}
      <BottomSheet shake={alternatives !== null} open={reschOpen} onClose={() => (setReschOpen(false), setAlternatives(null))} title={alternatives ? t("e1.title") : undefined}>
        {alternatives ? (
          <div className="flex flex-col gap-2.5">
            {alternatives.map((x) => (
              <SlotChip
                key={x.startAt}
                label={slotLabel(x.startAt, tz, lang)}
                onClick={() => {
                  pickSlot(x);
                  setAlternatives(null);
                }}
              />
            ))}
            <Button size="lg" variant="plain" block onClick={() => (setReschOpen(false), setAlternatives(null))}>
              {t("e1.other")}
            </Button>
          </div>
        ) : (
          moving &&
          draft.startAt && (
            <div className="flex flex-col gap-2.5">
              <h2 className="t-title mb-1 px-2">
                {t("d.resch.text", {
                  old_date: dateShort(moving.startAt, tz, lang),
                  old_time: time(moving.startAt, tz, lang),
                  new_date: dateShort(draft.startAt, tz, lang),
                  new_time: time(draft.startAt, tz, lang),
                })}
              </h2>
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
              <Button size="lg" variant="plain" block onClick={() => setReschOpen(false)}>
                {t("d.resch.keep")}
              </Button>
            </div>
          )
        )}
      </BottomSheet>

      <MonthSheet open={monthOpen} onClose={() => setMonthOpen(false)} days={items(dateRange(today, horizon))} max={maxFree} selected={date} onSelect={pickDay} />
    </Screen>
  );
}
