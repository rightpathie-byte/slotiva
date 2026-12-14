// S-SERVICES (F-C2, C-02): step label, title, category tabs (horizontal scroll), service rows grouped by category;
// up to 3 services (4th → hint T-LIMIT3, not an error); MainButton «Далі» with «N послуги · duration · price» above.
import { useEffect, useRef } from "react";
import { MAX_SERVICES_PER_VISIT } from "../../../../shared/types";
import { Ban } from "lucide-react";
import { useMe, useSalon } from "../../api/queries";
import { EmptyState } from "../../components/EmptyState";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { ServiceRow } from "../../components/ServiceRow";
import { Skeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { pickServices, totals } from "../../lib/booking";
import { getDraft, updateDraft, useDraft } from "../../lib/draft";
import { duration, price } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Services() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const draft = useDraft();
  const sections = useRef(new Map<string, HTMLElement>());

  useEffect(() => updateDraft({ step: "/book/services" }), []);

  // A home tile opens its category: scroll to it once the list is there.
  useEffect(() => {
    const focus = getDraft().focusCategory;
    if (!focus || !salon.data) return;
    sections.current.get(focus)?.scrollIntoView({ block: "start" });
    updateDraft({ focusCategory: null });
  }, [salon.data]);

  const goBack = () => back("/");

  if (salon.error) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
      </Screen>
    );
  }

  // S-BLOCKED (C-13): instead of the list.
  if (me.data?.blocked) {
    return (
      <Screen onBack={goBack}>
        <EmptyState icon={Ban} text={t("s.blocked")} />
      </Screen>
    );
  }

  const s = salon.data;
  const selected = draft.services;
  const full = selected.length >= MAX_SERVICES_PER_VISIT;

  const toggle = (id: string) => {
    if (selected.includes(id)) {
      haptic.select();
      updateDraft({ services: selected.filter((x) => x !== id), startAt: null });
      return;
    }
    if (full) {
      haptic.warning();
      toast("info", t("t.limit3"));
      return;
    }
    haptic.select();
    updateDraft({ services: [...selected, id], startAt: null });
  };

  const picked = s ? pickServices(s, selected) : [];
  const sum = totals(picked);
  const summary =
    picked.length > 0 ? (
      <div className="flex items-center justify-between gap-3 t-footnote">
        <span className="truncate text-text-muted">
          {t.plural("s.services.count", picked.length)} · {duration(sum.minutes, lang)}
        </span>
        <span className="shrink-0 font-bold tnum">{price(sum.priceMinor, lang)}</span>
      </div>
    ) : undefined;

  const categories = s ? [...s.categories].sort((a, b) => a.sort - b.sort) : [];
  const deposit = (mode: string) => (mode === "inherit" ? s?.rules.paymentMode : mode) !== "onsite";

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-4 px-4 pt-4">
        <StepHeader label={t("s.step", { n: 1 })} title={t("s.services.title")} subtitle={t("s.services.subtitle")} />

        <div className="sticky top-0 z-10 -mx-4 bg-bg px-4 py-2">
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {s
              ? categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => sections.current.get(c.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="pressable h-9 shrink-0 rounded-full border border-border bg-surface px-4 t-callout font-semibold"
                  >
                    {c.name[lang]}
                  </button>
                ))
              : Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-9 w-24 shrink-0 rounded-full" />)}
          </div>
        </div>

        {s
          ? categories.map((c) => {
              const list = s.services.filter((x) => x.categoryId === c.id).sort((a, b) => a.sort - b.sort);
              if (list.length === 0) return null;
              return (
                <section
                  key={c.id}
                  ref={(el) => {
                    if (el) sections.current.set(c.id, el);
                  }}
                  className="flex scroll-mt-16 flex-col gap-2"
                >
                  <h2 className="t-title">{c.name[lang]}</h2>
                  {list.map((x) => (
                    <ServiceRow
                      key={x.id}
                      name={x.name[lang]}
                      meta={`${duration(x.durationMin, lang)} · ${price(x.priceMinor, lang)}`}
                      badge={deposit(x.paymentMode) ? t("s.services.deposit") : undefined}
                      selected={selected.includes(x.id)}
                      dimmed={full}
                      onToggle={() => toggle(x.id)}
                    />
                  ))}
                </section>
              );
            })
          : Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[68px]" />)}
        <div className="h-4" />
      </div>

      <MainButton
        text={t("s.services.next")}
        disabled={picked.length === 0}
        summary={summary}
        onClick={() => {
          if (picked.length === 0) return;
          forward("/book/master");
        }}
      />
    </Screen>
  );
}
