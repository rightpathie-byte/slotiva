// S-ADM-STATS (A-09, artboard C-Admin): period → revenue with the change → bookings per day → other figures →
// load of the pros → top services. Every number comes from the server; here it is only shown.
import { ChartColumn } from "lucide-react";
import { useState } from "react";
import type { StatsDto } from "../../../../shared/types";
import { addDays } from "../../../../src/core/time";
import { useSalon } from "../../api/queries";
import { useStats } from "../../api/settings";
import { BarChart, ShareBar } from "../../components/BarChart";
import { Card } from "../../components/Card";
import { DateNav } from "../../components/DateNav";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { StatCard } from "../../components/StatCard";
import { TabBar } from "../../components/TabBar";
import { TextField } from "../../components/TextField";
import { price, rating, todayIn } from "../../lib/format";
import { back } from "../../lib/nav";
import { badPeriod, delta, periodOf, periodTitle, shiftPeriod, type Period, type PeriodKind } from "../../lib/stats";
import { useT } from "../../texts";

export function Stats() {
  const t = useT();
  const salon = useSalon();
  return (
    <Screen onBack={() => back("/admin")}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        {salon.error && !salon.data ? (
          <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
        ) : salon.data ? (
          <Body tz={salon.data.timezone} />
        ) : (
          <>
            <h1 className="t-display">{t("adm.tab.stats")}</h1>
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
      <Skeleton className="h-20 w-2/3" />
      <Skeleton className="h-48 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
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
      {kind === "custom" ? (
        <h1 className="t-display">{t("adm.tab.stats")}</h1>
      ) : (
        <DateNav
          title={t("adm.tab.stats")}
          subtitle={periodTitle(kind, period, lang)}
          onMove={(dir) => setAnchor(shiftPeriod(kind, period.from, dir))}
          onToday={current ? null : () => setAnchor(today)}
        />
      )}
      <Segmented
        value={kind}
        options={[
          { value: "week", label: t("adm.st.week") },
          { value: "month", label: t("adm.st.month") },
          { value: "custom", label: t("adm.st.custom") },
        ]}
        onChange={(k) => {
          setKind(k);
          setAnchor(today);
        }}
      />
      {kind === "custom" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t("adm.hr.from")} type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <TextField label={t("adm.hr.to")} type="date" min={custom.from} value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </div>
          {bad && <p className="t-footnote text-err-text">{t("adm.st.bad")}</p>}
        </>
      )}
      {bad ? null : stats.error && !stats.data ? (
        <ScreenError error={stats.error} onRetry={() => stats.refetch()} />
      ) : !stats.data ? (
        <Loading />
      ) : (
        <div className={`flex flex-col gap-4 transition-opacity duration-150 ${stats.isPlaceholderData ? "opacity-60" : ""}`}>
          <Figures s={stats.data} today={today} versus={t(kind !== "custom" && current ? `adm.st.vs_${kind}` : "adm.st.vs_prev")} />
        </div>
      )}
    </>
  );
}

function Figures({ s, today, versus }: { s: StatsDto; today: string; versus: string }) {
  const t = useT();
  const lang = t.lang;
  const { current: c, previous: p } = s;
  if (c.bookings === 0 && c.cancelPct === null && c.revenueMinor === 0 && c.rating === null) return <EmptyState icon={ChartColumn} text={t("adm.st.empty")} />;

  const change = (a: number | null, b: number | null) => {
    const d = delta(a, b);
    return d && `${d} ${versus}`;
  };
  /** Shares and ratings: the old value says more than a percentage of a percentage. */
  const was = (v: string | null) => v && t("adm.st.was", { value: v });
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

  return (
    <>
      <section className="flex flex-col gap-1">
        <span className="t-micro font-semibold text-text-muted">{t("adm.st.revenue")}</span>
        <span className="t-display lining-nums tabular-nums">{price(c.revenueMinor, lang)}</span>
        {change(c.revenueMinor, p.revenueMinor) && <span className="t-footnote font-semibold text-accent">{change(c.revenueMinor, p.revenueMinor)}</span>}
        <span className="t-footnote text-text-muted">
          {c.paidMinor > 0 ? t("adm.st.revenue_split", { paid: price(c.paidMinor, lang), due: price(c.revenueMinor - c.paidMinor, lang) }) : t("adm.st.revenue_note")}
        </span>
      </section>

      <Card className="p-4">
        <BarChart key={s.from} days={s.days} today={today} lang={lang} title={t("adm.st.per_day")} countLabel={(n) => t.plural("adm.count", n)} />
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <StatCard value={String(c.bookings)} label={t("adm.st.bookings")} note={change(c.bookings, p.bookings)} />
        <StatCard value={c.avgCheckMinor === null ? "—" : price(c.avgCheckMinor, lang)} label={t("adm.st.avg")} note={change(c.avgCheckMinor, p.avgCheckMinor)} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <StatCard value={pct(c.cancelPct)} label={t("adm.st.cancelled")} note={was(p.cancelPct === null ? null : pct(p.cancelPct))} />
        <StatCard value={pct(c.noShowPct)} label={t("adm.st.no_shows")} note={was(p.noShowPct === null ? null : pct(p.noShowPct))} />
        <StatCard value={c.rating === null ? "—" : rating(c.rating, lang)} label={t("adm.st.rating")} note={was(p.rating === null ? null : rating(p.rating, lang))} />
      </div>

      {s.masters.length > 0 && (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="t-callout font-bold">{t("adm.st.load")}</h2>
          {s.masters.map((m) => (
            <ShareBar key={m.id} label={m.name} pct={m.loadPct} />
          ))}
        </Card>
      )}
      {s.topServices.length > 0 && (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="t-callout font-bold">{t("adm.st.top")}</h2>
          {s.topServices.map((x) => (
            <ShareBar key={x.id} label={x.name[lang]} pct={x.pct} note={String(x.count)} />
          ))}
        </Card>
      )}
    </>
  );
}
