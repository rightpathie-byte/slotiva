// S-PARTS (decision 113): a time for each master by hand — other days, another master. Each row opens S-TIME for that
// master's services only.
import { UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useMe, useMyBookings, useSalon } from "../../api/queries";
import { IconTile } from "../../components/IconTile";
import { Chevron, InfoRow } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { Summary } from "../../components/Summary";
import { MasterAvatar } from "../../components/VisitParts";
import { bookingServices, pickServices, servicesShort, shownMaster, totals } from "../../lib/booking";
import { openPart, updateDraft, useDraft } from "../../lib/draft";
import { dateShort, duration, price, timeRange } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { partMs, visitOf } from "../../lib/visit";
import { useT } from "../../texts";
import { MoveVisitSheet } from "./MoveVisitSheet";

export function Parts() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const s = salon.data;
  const me = useMe();
  const draft = useDraft();
  const upcoming = useMyBookings("upcoming", draft.visit !== null);
  const moving = draft.visit ? visitOf(upcoming.data, draft.visit) : [];
  const [asking, setAsking] = useState(false);
  const { parts } = draft;

  useEffect(() => updateDraft({ step: "/book/parts", part: null }), []);
  useEffect(() => {
    if (!parts) back("/book/time");
  }, [parts]);

  const picked = s ? pickServices(s, draft.services) : [];
  const left = parts?.filter((p) => p.startAt === null).length ?? 0;
  const ready = !!parts && left === 0;
  // Moving: with every time as it was there is nothing to move.
  const same = draft.visit !== null && !!parts?.every((p) => moving.some((b) => b.id === p.bookingId && b.startAt === p.startAt && b.masterId === p.master));
  const total = draft.visit ? moving.reduce((n, b) => n + b.totalMinor, 0) : totals(picked).priceMinor;
  const next = () => {
    if (draft.visit) setAsking(true);
    else forward(me.data?.hasPhone ? "/book/confirm" : "/book/contact");
  };

  if (salon.error && !s) {
    return (
      <Screen onBack={() => back("/book/time")}>
        <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
      </Screen>
    );
  }
  return (
    <Screen onBack={() => back("/book/time")}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.parts.title")} subtitle={t("s.parts.text")} />
        {!s || !parts ? (
          <Skeleton className="h-40" />
        ) : (
          parts.map((p, i) => {
            const b = moving.find((x) => x.id === p.bookingId);
            const master = shownMaster(s, p.services, p.master);
            const ms = partMs(p, picked, moving);
            return (
              <button key={p.services.join()} type="button" onClick={() => (openPart(i), forward("/book/time"))} className="pressable rounded-lg bg-surface px-4 py-3.5">
                <InfoRow
                  left={master ? <MasterAvatar salon={s} id={master.id} size={48} /> : <IconTile icon={UsersRound} />}
                  label={master?.name ?? t("s.master.any")}
                  value={b ? bookingServices(b, lang) : servicesShort(pickServices(s, p.services).map((x) => x.name[lang]))}
                  note={
                    p.startAt ? (
                      <span className="t-callout tnum font-semibold text-accent">{`${dateShort(p.startAt, s.timezone, lang)}, ${timeRange(p.startAt, p.startAt + ms, s.timezone, lang)}`}</span>
                    ) : (
                      duration(ms / 60_000, lang)
                    )
                  }
                  right={p.startAt ? <Chevron /> : <span className="t-callout shrink-0 font-semibold text-accent">{t("s.my.again")}</span>}
                />
              </button>
            );
          })
        )}
      </div>
      {!asking && (
        <MainButton
          text={t("s.services.next")}
          disabled={!ready || same}
          summary={<Summary left={ready ? t("s.parts.ready") : t("s.parts.left", { n: left })} tail="" price={price(total, lang)} />}
          onClick={next}
        />
      )}
      {s && <MoveVisitSheet open={asking} onClose={() => setAsking(false)} salon={s} moving={moving} />}
    </Screen>
  );
}
