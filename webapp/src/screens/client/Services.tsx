// S-SERVICES (F-C2, C-02): categories as cards that open and close, services with checkboxes inside; up to 3 services
// (4th → hint T-LIMIT3, not an error); MainButton «Далі · 1 послуга» with names, duration and price above it.
import { Ban, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MAX_SERVICES_PER_VISIT } from "../../../../shared/constants";
import { useMe, useSalon } from "../../api/queries";
import { EmptyState } from "../../components/EmptyState";
import { iconFor } from "../../components/icons";
import { IconTile } from "../../components/IconTile";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { ServiceRow } from "../../components/ServiceRow";
import { Skeleton } from "../../components/Skeleton";
import { Summary } from "../../components/Summary";
import { toast } from "../../components/Toast";
import { knownServices, minPriceByCategory, pickServices, servicesShort, totals } from "../../lib/booking";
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
  const cards = useRef(new Map<string, HTMLElement>());
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);

  useEffect(() => updateDraft({ step: "/book/services" }), []);

  // Opened at the start: the category tapped on the home screen, those with chosen services, or the first one.
  useEffect(() => {
    const s = salon.data;
    if (!s || open) return;
    const { focusCategory: focus, services } = getDraft();
    const ids = new Set(s.services.filter((x) => services.includes(x.id)).map((x) => x.categoryId));
    if (focus) ids.add(focus);
    const first = [...s.categories].sort((a, b) => a.sort - b.sort)[0];
    if (ids.size === 0 && first) ids.add(first.id);
    setOpen(ids);
    if (focus) {
      updateDraft({ focusCategory: null });
      requestAnimationFrame(() => cards.current.get(focus)?.scrollIntoView({ block: "nearest" }));
    }
  }, [salon.data, open]);

  // Services removed since the draft was made would hold their places in the visit for ever: they are not on the screen.
  useEffect(() => {
    if (!salon.data) return;
    const { services } = getDraft();
    const known = knownServices(salon.data, services);
    if (known.length < services.length) updateDraft({ services: known, startAt: null, parts: null, part: null });
  }, [salon.data]);

  const goBack = () => back("/");

  if (salon.error && !salon.data) {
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
      updateDraft({ services: selected.filter((x) => x !== id), startAt: null, parts: null, part: null });
      return;
    }
    if (full) {
      haptic.warning();
      toast("info", t("t.limit3"));
      return;
    }
    haptic.select();
    updateDraft({ services: [...selected, id], startAt: null, parts: null, part: null });
  };

  const picked = s ? pickServices(s, selected) : [];
  const sum = totals(picked);
  const minPrice = s ? minPriceByCategory(s) : new Map<string, number>();
  const deposit = (mode: string) => (mode === "inherit" ? s?.rules.paymentMode : mode) !== "onsite";

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.services.title")} />
        {s
          ? [...s.categories]
              .sort((a, b) => a.sort - b.sort)
              .map((c) => {
                const list = s.services.filter((x) => x.categoryId === c.id).sort((a, b) => a.sort - b.sort);
                if (list.length === 0) return null;
                const shown = open?.has(c.id) ?? false;
                const chosen = list.filter((x) => selected.includes(x.id));
                return (
                  <section
                    key={c.id}
                    ref={(el) => {
                      if (el) cards.current.set(c.id, el);
                    }}
                    className="scroll-my-2 rounded-lg bg-surface px-4"
                  >
                    <button
                      type="button"
                      aria-expanded={shown}
                      onClick={() => {
                        haptic.select();
                        const next = new Set(open);
                        if (!next.delete(c.id)) next.add(c.id);
                        setOpen(next);
                      }}
                      className="flex min-h-[72px] w-full items-center gap-3.5 py-3 text-left"
                    >
                      <IconTile icon={iconFor(c.icon)} size={46} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="t-headline">{c.name[lang]}</span>
                        {!shown && (
                          <span className={`t-footnote ${chosen.length ? "font-semibold text-accent" : "text-text-muted"}`}>
                            {chosen.length
                              ? servicesShort(chosen.map((x) => x.name[lang]))
                              : `${t.plural("s.services.count", list.length)}, ${t("s.home.from", { price: price(minPrice.get(c.id) ?? 0, lang) })}`}
                          </span>
                        )}
                      </span>
                      <ChevronDown size={20} className={`shrink-0 text-text-muted transition-transform duration-150 ${shown ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                    {shown && (
                      <div className="pb-1">
                        {list.map((x) => (
                          <ServiceRow
                            key={x.id}
                            name={x.name[lang]}
                            duration={duration(x.durationMin, lang)}
                            price={price(x.priceMinor, lang)}
                            badge={deposit(x.paymentMode) ? t("s.services.deposit") : undefined}
                            selected={selected.includes(x.id)}
                            dimmed={full}
                            onToggle={() => toggle(x.id)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })
          : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className={i ? "h-[72px]" : "h-80"} />)}
      </div>

      <MainButton
        text={picked.length ? t("s.services.next.count", { count: t.plural("s.services.count", picked.length) }) : t("s.services.next")}
        disabled={picked.length === 0}
        summary={picked.length ? <Summary left={servicesShort(picked.map((x) => x.name[lang]))} tail={` · ${duration(sum.minutes, lang)}`} price={price(sum.priceMinor, lang)} /> : undefined}
        onClick={() => {
          if (picked.length === 0) return;
          // A master who does not do all of these is dropped: «any» instead of an empty screen.
          const m = s?.masters.find((x) => x.id === draft.master);
          if (draft.master !== "any" && !picked.every((x) => m?.serviceIds.includes(x.id))) updateDraft({ master: "any" });
          forward("/book/time");
        }}
      />
    </Screen>
  );
}
