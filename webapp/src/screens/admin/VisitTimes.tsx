// S-ADM-NEW, no one master does all the services (decision 124): the same ready-made timetables as the client sees, or
// a master and a time for each part by hand. Reports the parts once every one of them has a time, null until then.
import { CalendarClock, ListChecks } from "lucide-react";
import { useState } from "react";
import type { AdminMasterDto, AdminScheduleDto, SalonDto } from "../../../../shared/types";
import { usePlans } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { InfoRow, RoundButton } from "../../components/InfoRow";
import { PlanCard } from "../../components/PlanCard";
import { ScreenError } from "../../components/QueryState";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { MasterAvatar, VisitPartRow } from "../../components/VisitParts";
import { pickServices, totals } from "../../lib/booking";
import { duration } from "../../lib/format";
import { chosenParts, handParts, type HandPart, type VisitPart } from "../../lib/newBooking";
import { timeIssue } from "../../lib/schedule";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";
import { TimePicker } from "./TimePicker";

interface Props {
  salon: SalonDto;
  masters: readonly AdminMasterDto[];
  services: readonly string[];
  /** The day the form is open on, and the free window it was opened from. */
  date: string;
  preset: { masterId: string | null; startAt: number | null };
  week: AdminScheduleDto;
  onChange: (parts: VisitPart[] | null) => void;
}

export function VisitTimes({ salon, masters, services, date, preset, week, onChange }: Props) {
  const t = useT();
  const { lang } = t;
  const tz = salon.timezone;
  const plans = usePlans({ services: services.join(",") });
  const minutes = (ids: readonly string[]) => totals(pickServices(salon, ids)).minutes;
  const names = (ids: readonly string[]) => pickServices(salon, ids).map((x) => x.name[lang]).join(", ");
  const byHand = () =>
    handParts(salon, masters, services, date, preset, (p) => timeIssue(week, { masterId: p.master, date, tz, durationMin: minutes(p.services) }, p.startAt) === null);

  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  // From a free window: its master and time are already in, so straight to choosing by hand.
  const [hand, setHand] = useState<HandPart[] | null>(() => {
    const parts = byHand();
    return parts.some((p) => p.startAt !== null) ? parts : null;
  });

  const change = (i: number, next: Partial<HandPart>) => {
    if (!hand) return;
    let list = hand.map((p, n) => (n === i ? { ...p, ...next } : p));
    // The client is here that day anyway: the parts still without a time open on the same one.
    if (next.startAt) list = list.map((p) => (p.startAt === null ? { ...p, date: list[i]!.date } : p));
    setHand(list);
    setOpen(next.startAt ? null : i);
    onChange(chosenParts(list, minutes));
  };

  if (!hand) {
    return (
      <>
        <h2 className="t-headline px-2 pt-1.5">{t("s.plans.title")}</h2>
        {plans.error && !plans.data ? (
          <ScreenError error={plans.error} onRetry={() => plans.refetch()} />
        ) : !plans.data ? (
          <Skeleton className="h-[230px]" />
        ) : plans.data.length === 0 ? (
          <p className="t-callout px-2 text-text-muted">{t("s.plans.none")}</p>
        ) : (
          <div role="radiogroup" aria-label={t("s.plans.title")} className="flex flex-col gap-2.5">
            {plans.data.map((p) => {
              const id = p.parts.map((x) => `${x.masterId}${x.startAt}`).join();
              return (
                <PlanCard
                  key={id}
                  plan={p}
                  salon={salon}
                  nameOf={(x) => names(x.services)}
                  selected={id === picked}
                  onPick={() => {
                    haptic.select();
                    setPicked(id);
                    onChange(p.parts.map((x) => ({ services: x.services, master: x.masterId, startAt: x.startAt, endAt: x.endAt })));
                  }}
                />
              );
            })}
          </div>
        )}
        <Button
          size="lg"
          variant="soft"
          icon={<CalendarClock size={18} aria-hidden="true" />}
          onClick={() => {
            setPicked(null);
            setHand(byHand());
            onChange(null);
          }}
        >
          {t("s.plans.hand")}
        </Button>
      </>
    );
  }

  const active = open ?? hand.findIndex((p) => p.startAt === null);
  return (
    <>
      <h2 className="t-headline px-2 pt-1.5">{t("s.parts.title")}</h2>
      {hand.map((p, i) => {
        const length = minutes(p.services);
        const able = masters.filter((m) => p.services.every((id) => m.serviceIds.includes(id)));
        const master = able.find((m) => m.id === p.master);
        const key = p.services.join();
        if (i !== active && p.startAt !== null) {
          return (
            <Card key={key} className="px-4 py-1">
              <VisitPartRow
                avatar={<MasterAvatar salon={salon} id={p.master} size={44} />}
                startAt={p.startAt}
                endAt={p.startAt + length * 60_000}
                tz={tz}
                withDate
                services={names(p.services)}
                note={master?.name ?? ""}
                right={<RoundButton label={t("adm.new.change")} onClick={() => setOpen(i)} />}
              />
            </Card>
          );
        }
        const head = <InfoRow left={<MasterAvatar salon={salon} id={p.master} size={44} />} label={master?.name} value={names(p.services)} note={duration(length, lang)} />;
        if (i !== active) {
          return (
            <button key={key} type="button" onClick={() => setOpen(i)} className="pressable rounded-lg bg-surface px-4 py-3.5">
              {head}
            </button>
          );
        }
        return (
          <Card key={key} className="flex flex-col gap-4 p-4">
            {head}
            {able.length > 1 && (
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                {able.map((m) => (
                  <span key={m.id} className="shrink-0">
                    <SlotChip wide label={m.name} selected={m.id === p.master} onClick={() => change(i, { master: m.id, startAt: null })} />
                  </span>
                ))}
              </div>
            )}
            {master && (
              <TimePicker
                key={master.id}
                master={master}
                tz={tz}
                durationMin={length}
                taken={chosenParts(hand.filter((x, n) => n !== i && x.startAt !== null), minutes) ?? []}
                date={p.date}
                onDate={(d) => change(i, { date: d, startAt: null })}
                value={p.startAt}
                onPick={(startAt) => {
                  haptic.select();
                  change(i, { startAt });
                }}
              />
            )}
          </Card>
        );
      })}
      <Button
        size="lg"
        variant="ghost"
        icon={<ListChecks size={18} aria-hidden="true" />}
        onClick={() => {
          setHand(null);
          setOpen(null);
          onChange(null);
        }}
      >
        {t("adm.new.plans")}
      </Button>
    </>
  );
}
