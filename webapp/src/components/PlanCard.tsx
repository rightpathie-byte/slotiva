// One ready-made timetable of a visit to several masters (decision 113): for the client (S-PLANS) and the admin (S-ADM-NEW).
import { Check } from "lucide-react";
import type { PlanDto, SalonDto } from "../../../shared/types";
import { diffDays, utcToLocal } from "../../../src/core/time";
import { dateShort, dayWord, duration, timeRange, todayIn } from "../lib/format";
import { days, span } from "../lib/visit";
import { useT } from "../texts";
import { MasterAvatar } from "./VisitParts";

/** Waiting that is worth a word. */
const WAIT_FROM_MIN = 15;

interface PlanCardProps {
  plan: PlanDto;
  salon: SalonDto;
  nameOf: (p: PlanDto["parts"][number]) => string;
  selected: boolean;
  onPick: () => void;
}

export function PlanCard({ plan, salon, nameOf, selected, onPick }: PlanCardProps) {
  const t = useT();
  const lang = t.lang;
  const tz = salon.timezone;
  const { startAt, endAt } = span(plan.parts);
  const oneDay = days(plan.parts, tz).length === 1;
  const near = diffDays(todayIn(tz), utcToLocal(startAt, tz).date) <= 1;
  const when = oneDay
    ? `${near ? `${dayWord(startAt, tz, lang)}, ` : ""}${dateShort(startAt, tz, lang)}, ${timeRange(startAt, endAt, tz, lang)}`
    : [...new Set(plan.parts.map((p) => dateShort(p.startAt, tz, lang)))].join(" · ");
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onPick} className={`pressable rounded-lg bg-surface px-4 pb-3.5 pt-3.5 text-left ring-inset ${selected ? "ring-2 ring-accent" : ""}`}>
      <span className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-headline">{t(`s.plans.kind.${plan.kind}`)}</span>
          <span className="t-callout tnum text-text-muted">{when}</span>
        </span>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${selected ? "bg-accent text-on-accent" : "border-[1.5px] border-text-muted"}`} aria-hidden="true">
          {selected && <Check size={17} strokeWidth={3} />}
        </span>
      </span>
      <span className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3">
        {plan.parts.map((p) => (
          <span key={p.startAt} className="flex items-center gap-3">
            <MasterAvatar salon={salon} id={p.masterId} size={36} />
            <span className="t-callout line-clamp-2 min-w-0 flex-1 font-medium">{nameOf(p)}</span>
            <span className="t-callout tnum flex shrink-0 flex-col text-right font-semibold">
              {!oneDay && <span className="t-footnote font-normal text-text-muted">{dateShort(p.startAt, tz, lang)}</span>}
              {timeRange(p.startAt, p.endAt, tz, lang)}
            </span>
          </span>
        ))}
      </span>
      {plan.waitMin >= WAIT_FROM_MIN && <span className="t-footnote mt-2.5 block text-text-muted">{t("s.plans.wait", { duration: duration(plan.waitMin, lang) })}</span>}
    </button>
  );
}
