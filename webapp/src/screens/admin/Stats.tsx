// S-ADM-STATS (A-09): period → revenue with the change → bookings per day → other figures → load of the pros →
// top services and rating. Every number comes from the server; here it is only shown.
import { ChartColumn, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { StatsDto } from "../../../../shared/types";
import { addDays } from "../../../../src/core/time";
import { useSalon } from "../../api/queries";
import { useStats } from "../../api/settings";
import { Avatar } from "../../components/Avatar";
import { BarChart, ShareBar } from "../../components/BarChart";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { RoundButton } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { StatCard } from "../../components/StatCard";
import { TabBar } from "../../components/TabBar";
import { TextField } from "../../components/TextField";
import { dateSpan, monthTitle, price, rating, todayIn } from "../../lib/format";
import { badPeriod, delta, periodOf, shiftPeriod, type Period, type PeriodKind } from "../../lib/stats";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Stats() {
  const t = useT();
  const salon = useSalon();
  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        {salon.error && !salon.data ? (
          <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
        ) : salon.data ? (
          <Body tz={salon.data.timezone} />
        ) : (
          <>
            <StepHeader title={t("adm.tab.stats")} />
            <Loading />
          </>
        )}
      </div>
      <TabBar kind="admin" />
    </Screen>
  );
}

function Loading() {
  return (
    <>
      <Skeleton className="h-32" />
      <Skeleton className="h-48" />
      <Skeleton className="h-40" />
    </>
  );
}

function Body({ tz }: { tz: string }) {
  const t = useT();
  const lang = t.lang;
  const today = todayIn(tz);
  const [kind, setKind] = useState<PeriodKind>("week");
  const [anchor, setAnchor] = useState(today);
  const [custom, setCustom] = useState<Period>({ from: addDays(today, -13), to: today });

  const period = kind === "custom" ? custom : periodOf(kind, anchor);
  const bad = badPeriod(period);
  const stats = useStats(period.from, period.to, !bad);
  const current = period.from <= today && today <= period.to;

  return (
    <>
      <header className="flex items-center justify-between gap-3 pl-2">
        <h1 className="t-display min-w-0 truncate">{t("adm.tab.stats")}</h1>
        {/* The phone's own list of options over a pill. */}
        <label className="pressable t-callout relative inline-flex h-12 shrink-0 items-center gap-1.5 rounded-[22px] bg-fill px-4 font-semibold">
          {t(`adm.st.${kind}`)}
          <ChevronDown size={16} aria-hidden="true" />
          <select
            aria-label={t("adm.st.period")}
            value={kind}
            onChange={(e) => {
              haptic.select();
              setKind(e.target.value as PeriodKind);
              setAnchor(today);
            }}
            className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-[16px] opacity-0"
          >
            {(["week", "month", "custom"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`adm.st.${k}`)}
              </option>
            ))}
          </select>
        </label>
      </header>
      {kind === "custom" && (
        <Card className="flex flex-col gap-2 p-4">
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t("adm.hr.from")} type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <TextField label={t("adm.hr.to")} type="date" min={custom.from} value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </div>
          {bad && <p className="t-footnote text-err-text">{t("adm.st.bad")}</p>}
        </Card>
      )}
      {bad ? null : stats.error && !stats.data ? (
        <ScreenError error={stats.error} onRetry={() => stats.refetch()} />
      ) : !stats.data ? (
        <Loading />
      ) : (
        <div className={`flex flex-col gap-2.5 transition-opacity duration-150 ${stats.isPlaceholderData ? "opacity-60" : ""}`}>
          <Figures
            s={stats.data}
            today={today}
            versus={kind !== "custom" && current ? kind : "prev"}
            title={kind === "month" ? `${monthTitle(period.from, lang)} ${period.from.slice(0, 4)}` : dateSpan(period.from, period.to, lang)}
            onMove={kind === "custom" ? null : (dir) => setAnchor(shiftPeriod(kind, period.from, dir))}
          />
        </div>
      )}
    </>
  );
}

interface FiguresProps {
  s: StatsDto;
  today: string;
  versus: "week" | "month" | "prev";
  /** «14–20 груд». */
  title: string;
  onMove: ((dir: -1 | 1) => void) | null;
}

function Figures({ s, today, versus, title, onMove }: FiguresProps) {
  const t = useT();
  const lang = t.lang;
  const photos = useSalon().data?.masters;
  const { current: c, previous: p } = s;
  const empty = c.bookings === 0 && c.cancelPct === null && c.revenueMinor === 0 && c.rating === null;
  const d = delta(c.revenueMinor, p.revenueMinor);
  const change = d === null ? null : d === 0 ? t(`adm.st.same_${versus}`) : t(`adm.st.${d > 0 ? "more" : "less"}_${versus}`, { n: Math.abs(d) });
  /** Shares and ratings: the old value says more than a percentage of a percentage. */
  const was = (v: string | null) => v && t("adm.st.was", { value: v });
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

  return (
    <>
      <section className="flex flex-col gap-1 rounded-lg bg-tint p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="t-callout">{t("adm.st.revenue_for", { period: title })}</span>
          {onMove && (
            <span className="-my-1.5 flex shrink-0 gap-1.5">
              <RoundButton icon={ChevronLeft} label={t("adm.prev")} onClick={() => onMove(-1)} />
              <RoundButton icon={ChevronRight} label={t("adm.next_day")} onClick={() => onMove(1)} />
            </span>
          )}
        </div>
        <span className="text-[34px] font-bold leading-10 tracking-[-0.02em] tabular-nums lining-nums">{price(c.revenueMinor, lang)}</span>
        {change && <span className="t-callout font-semibold">{change}</span>}
        {!empty && (
          <span className="t-footnote">
            {c.paidMinor > 0 ? t("adm.st.revenue_split", { paid: price(c.paidMinor, lang), due: price(c.revenueMinor - c.paidMinor, lang) }) : t("adm.st.revenue_note")}
          </span>
        )}
      </section>
      {empty ? <EmptyState icon={ChartColumn} text={t("adm.st.empty")} /> : details()}
    </>
  );

  function details() {
    return (
      <>
      <Card className="p-4">
        <BarChart key={s.from} days={s.days} today={today} lang={lang} title={t("adm.st.per_day")} countLabel={(n) => t.plural("adm.count", n)} />
      </Card>

      <div className="grid grid-cols-3 gap-2.5">
        <StatCard value={c.avgCheckMinor === null ? "—" : price(c.avgCheckMinor, lang)} label={t("adm.st.avg")} note={was(p.avgCheckMinor === null ? null : price(p.avgCheckMinor, lang))} />
        <StatCard value={pct(c.cancelPct)} label={t("adm.st.cancelled")} note={was(p.cancelPct === null ? null : pct(p.cancelPct))} />
        <StatCard value={pct(c.noShowPct)} label={t("adm.st.no_shows")} note={was(p.noShowPct === null ? null : pct(p.noShowPct))} />
      </div>

      {s.masters.length > 0 && (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="t-headline">{t("adm.st.load")}</h2>
          {s.masters.map((m, i) => (
            <div key={m.id} className="flex items-center gap-3">
              <Avatar name={m.name} photo={photos?.find((x) => x.id === m.id)?.photo ?? null} size={36} index={i} />
              <span className="min-w-0 flex-1">
                <ShareBar label={m.name} pct={m.loadPct} />
              </span>
            </div>
          ))}
        </Card>
      )}
      {s.topServices.length > 0 && (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="t-headline">{t("adm.st.top")}</h2>
          {s.topServices.map((x) => (
            <ShareBar key={x.id} label={x.name[lang]} pct={x.pct} note={String(x.count)} />
          ))}
        </Card>
      )}
      {c.rating !== null && <StatCard value={rating(c.rating, lang)} label={t("adm.st.rating")} note={was(p.rating === null ? null : rating(p.rating, lang))} />}
      </>
    );
  }
}
