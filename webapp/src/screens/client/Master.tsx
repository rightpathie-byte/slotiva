// S-MASTER (C-03): first card «Будь-який вільний» (users icon), then masters who do ALL the chosen services
// (photo, name, role, rating). A tap goes straight on — no MainButton. Nobody fits → explanation + «Змінити послуги».
import { ChevronRight, Star, UserX, Users } from "lucide-react";
import { useEffect } from "react";
import { useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { mastersFor } from "../../lib/booking";
import { updateDraft, useDraft } from "../../lib/draft";
import { rating } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Master() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const draft = useDraft();

  useEffect(() => updateDraft({ step: "/book/master" }), []);
  useEffect(() => {
    if (draft.services.length === 0) back("/book/services");
  }, [draft.services.length]);

  const goBack = () => back("/book/services");
  const choose = (master: string) => {
    haptic.select();
    if (master !== draft.master) updateDraft({ master, startAt: null });
    forward("/book/time");
  };

  if (salon.error) {
    return (
      <Screen onBack={goBack}>
        <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
      </Screen>
    );
  }

  const s = salon.data;
  const list = s ? mastersFor(s, draft.services) : [];
  const allIndex = new Map(s?.masters.map((m, i) => [m.id, i]) ?? []);

  return (
    <Screen onBack={goBack}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <StepHeader label={t("s.step", { n: 2 })} title={t("s.master.title")} />

        {!s && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[76px] rounded-lg" />)}

        {s && list.length === 0 && <EmptyState icon={UserX} text={t("s.master.empty")} action={{ label: t("s.master.empty.cta"), onClick: goBack }} />}

        {s && list.length > 0 && (
          <div className="flex flex-col gap-2">
            {(
              <Row selected={draft.master === "any"} onClick={() => choose("any")}>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-soft text-accent">
                  <Users size={22} aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-headline truncate">{t("s.master.any")}</span>
                  <span className="t-footnote truncate text-text-muted">{t("s.master.any.text")}</span>
                </span>
              </Row>
            )}
            {list.map((m) => (
              <Row key={m.id} selected={draft.master === m.id} onClick={() => choose(m.id)}>
                <Avatar name={m.name} photo={m.photo} size={48} index={allIndex.get(m.id) ?? 0} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-headline truncate">{m.name}</span>
                  <span className="flex items-center gap-1.5 t-footnote text-text-muted">
                    <span className="truncate">{m.title[lang]}</span>
                    {m.rating && (
                      <span className="flex shrink-0 items-center gap-0.5 font-semibold text-text">
                        · <Star size={13} className="fill-star text-star" aria-hidden="true" />
                        <span className="tnum">{rating(m.rating.avg, lang)}</span>
                        <span className="font-normal text-text-muted tnum">({m.rating.count})</span>
                      </span>
                    )}
                  </span>
                </span>
              </Row>
            ))}
          </div>
        )}
      </div>
    </Screen>
  );
}

function Row({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`pressable flex items-center gap-3 rounded-lg border bg-surface px-3.5 py-3.5 text-left ${selected ? "border-accent" : "border-border"}`}
    >
      {children}
      <ChevronRight size={20} className="shrink-0 text-text-muted" aria-hidden="true" />
    </button>
  );
}
