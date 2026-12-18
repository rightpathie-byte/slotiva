// S-HOME (05-design §7). Someone who has been here: salon card → «Як минулого разу» with three times → the nearest
// visit and «Усі послуги»; the button books the chosen time. Someone new: salon card → «Що робимо?» categories.
import { ArrowRight, CalendarCheck, Star } from "lucide-react";
import { useEffect, useState } from "react";
import type { BookingDto, SalonDto } from "../../../../shared/types";
import { utcToLocal } from "../../../../src/core/time";
import { useMe, useMyBookings, useSalon, useTips } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { Card } from "../../components/Card";
import { iconFor } from "../../components/icons";
import { InfoRow } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { RoleSwitcher } from "../../components/RoleSwitcher";
import { Screen } from "../../components/Screen";
import { ServiceTile } from "../../components/ServiceTile";
import { Skeleton } from "../../components/Skeleton";
import { QuickSlots } from "../../components/SlotChip";
import { TabBar } from "../../components/TabBar";
import { draftFromBooking, isMadeUp, mapsUrl, minPriceByCategory, pickServices, salonRating, servicesShort, totals } from "../../lib/booking";
import { resetDraft, restorableDraft, type Draft } from "../../lib/draft";
import { dayWord, duration, price, rating, slotPhrase, time, timeRange, todayIn } from "../../lib/format";
import { forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { firstDay, groupVisits, span } from "../../lib/visit";
import { useT } from "../../texts";

const startBooking = (patch: Parameters<typeof resetDraft>[0] = {}) => {
  resetDraft(patch);
  forward("/book/services");
};

export function Home() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const me = useMe();
  const upcoming = useMyBookings("upcoming");
  const past = useMyBookings("past");
  // E8: an unfinished booking (≤ 30 min) is offered here, never opened by itself (decision #51).
  const [resume, setResume] = useState<Draft | null>(null);
  useEffect(() => {
    let alive = true;
    restorableDraft().then((d) => alive && setResume(d));
    return () => {
      alive = false;
    };
  }, []);

  const s = salon.data;
  // A made-up visit of the demo does not count: a new visitor sees what the salon offers first.
  const last = past.data?.find((b) => b.status === "completed" && !isMadeUp(b));
  const again = last && s ? draftFromBooking(last, s, "rebook") : null;
  const repeat = again && again.services.length > 0 && !me.data?.blocked ? again : null;
  const tips = useTips(repeat?.services ?? [], repeat?.master ?? "any", s?.timezone ?? "Europe/Kyiv", s && repeat ? todayIn(s.timezone) : null, Math.min(s?.rules.horizonDays ?? 30, 31));
  const [picked, setPicked] = useState<number | null>(null);
  const slot = repeat ? (tips?.find((x) => x.slot.startAt === picked) ?? tips?.[0])?.slot.startAt : undefined;

  if (salon.error && !s) {
    return (
      <Screen>
        <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
        <TabBar />
      </Screen>
    );
  }

  const visit = groupVisits(upcoming.data ?? [])[0];
  const next = visit?.[0];
  // From the first master of that day to the last.
  const today = s && visit ? span(firstDay(visit, s.timezone)) : null;
  // What to show depends on the visits: decide once, without the layout jumping.
  const ready = s && !past.isPending && !upcoming.isPending;

  const bookSlot = () => {
    if (!s || !repeat || !slot) return startBooking();
    const step = me.data?.hasPhone ? "/book/confirm" : "/book/contact";
    resetDraft({ ...repeat, startAt: slot, date: utcToLocal(slot, s.timezone).date, step });
    forward(step);
  };
  const cta = s && slot ? t("s.home.cta.time", { slot: slotPhrase(slot, s.timezone, lang) }) : t("s.home.cta");

  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pt-1">
        <SalonCard s={s} />

        {resume?.step && s && pickServices(s, resume.services).length > 0 && (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              if (resume.step) forward(resume.step);
            }}
            className="pressable flex items-center gap-3 rounded-lg bg-surface px-4 py-3.5 text-left ring-2 ring-inset ring-accent"
          >
            <span className="t-callout line-clamp-2 min-w-0 flex-1 font-semibold">
              {t("s.home.continue", { services_short: servicesShort(pickServices(s, resume.services).map((x) => x.name[lang])) })}
            </span>
            <ArrowRight size={20} className="shrink-0 text-accent" aria-hidden="true" />
          </button>
        )}

        {!ready ? (
          <>
            <Skeleton className="h-[150px]" />
            <div className="grid grid-cols-2 gap-2.5">
              <Skeleton className="h-[148px]" />
              <Skeleton className="h-[148px]" />
            </div>
          </>
        ) : (
          <>
            {repeat && last && (
              <Card className="flex flex-col gap-3 p-4">
                <RepeatHead s={s} last={last} repeat={repeat} />
                {tips === null ? (
                  <Skeleton className="h-[58px] rounded-[18px]" />
                ) : (
                  <QuickSlots
                    compact
                    items={tips.map(({ slot: x }) => ({ key: x.startAt, time: time(x.startAt, s.timezone, lang), day: dayWord(x.startAt, s.timezone, lang) }))}
                    selected={slot ?? null}
                    onPick={(key) => {
                      haptic.select();
                      setPicked(key);
                    }}
                  />
                )}
              </Card>
            )}

            {(visit || repeat) && (
              <div className={`grid gap-2.5 ${next && repeat ? "grid-cols-2" : "grid-cols-1"}`}>
                {visit && next && today && (
                  <button type="button" onClick={() => forward("/my")} className={`pressable flex flex-col justify-between gap-2 rounded-lg bg-tint p-4 text-left ${repeat ? "min-h-[148px]" : ""}`}>
                    <CalendarCheck size={24} className="text-tint-accent" aria-hidden="true" />
                    <span className="flex min-w-0 flex-col self-stretch">
                      <span className="t-footnote">{t("s.home.ticket")}</span>
                      <span className={`block font-bold first-letter:uppercase ${lang === "en" && repeat ? "text-[17px] leading-[22px]" : "text-[20px] leading-6"}`}>
                        {dayWord(next.startAt, s.timezone, lang)}, <span className="tnum whitespace-nowrap">{timeRange(today.startAt, today.endAt, s.timezone, lang)}</span>
                      </span>
                      <span className="t-footnote truncate">{visit.length > 1 ? t.plural("s.home.masters", visit.length) : next.masterName}</span>
                    </span>
                  </button>
                )}
                {repeat && <AllServices s={s} tall={!!next} />}
              </div>
            )}

            {!repeat && (
              <section className="flex flex-col gap-2.5 pt-1">
                <h2 className="px-2 text-[22px] font-bold leading-7 tracking-[-0.02em]">{t("s.home.section")}</h2>
                <Categories s={s} />
              </section>
            )}
          </>
        )}

        <p className="t-footnote pb-1 pt-2 text-center text-text-muted">{t("s.home.footer")}</p>
      </div>
      <TabBar action={{ label: cta, onClick: bookSlot }} />
    </Screen>
  );
}

function SalonCard({ s }: { s: SalonDto | undefined }) {
  const t = useT();
  const lang = t.lang;
  const r = s ? salonRating(s) : null;
  const route = s ? mapsUrl(s) : null;
  const [broken, setBroken] = useState<string | null>(null); // the salon's own cover comes from Telegram and may fail
  return (
    <div className="relative overflow-hidden rounded-lg bg-surface">
      {s?.cover && s.cover !== broken ? (
        <img src={s.cover} alt="" onError={() => setBroken(s.cover)} className="h-[138px] w-full bg-tint object-cover object-[50%_70%] [filter:var(--cover-dim)]" />
      ) : (
        <div className={`h-[138px] bg-tint ${s ? "" : "skeleton"}`} />
      )}
      <RoleSwitcher className="absolute right-2.5 top-2.5" />
      <div className="px-4 pb-1 pt-3">
        {s ? (
          <>
            <h1 className="line-clamp-2 text-[26px] font-bold leading-[30px] tracking-[-0.02em]">{s.name}</h1>
            <div className="t-callout flex min-h-11 items-center gap-1.5 text-text-muted">
              {r && (
                <span className="flex shrink-0 items-center gap-1.5">
                  <Star size={15} className="fill-accent text-accent" aria-hidden="true" />
                  <span className="tnum font-bold text-text">{rating(r.avg, lang)}</span>
                </span>
              )}
              {s.address && route ? (
                <button type="button" onClick={() => openLink(route)} className="min-h-11 min-w-0 truncate text-left">
                  {s.address[lang]}
                </button>
              ) : (
                <span className="truncate">{s.address?.[lang] ?? s.tagline[lang]}</span>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2 pb-3">
            <Skeleton className="h-7 w-2/3" />
            <Skeleton className="h-5 w-full" />
          </div>
        )}
      </div>
    </div>
  );
}

function RepeatHead({ s, last, repeat }: { s: SalonDto; last: BookingDto; repeat: { services: string[]; master: string } }) {
  const t = useT();
  const lang = t.lang;
  const services = pickServices(s, repeat.services);
  const sum = totals(services);
  const index = s.masters.findIndex((m) => m.id === repeat.master);
  const master = s.masters[index];
  return (
    <InfoRow
      left={<Avatar name={master?.name ?? last.masterName} photo={master?.photo ?? null} size={52} index={Math.max(0, index)} />}
      label={master ? t("s.home.again", { master: master.name }) : t("s.home.again.any")}
      value={<span className="line-clamp-3">{servicesShort(services.map((x) => x.name[lang]))}</span>}
      note={`${duration(sum.minutes, lang)} · ${price(sum.priceMinor, lang)}`}
    />
  );
}

function AllServices({ s, tall }: { s: SalonDto; tall: boolean }) {
  const t = useT();
  return (
    <button type="button" onClick={() => startBooking()} className={`pressable flex justify-between gap-2 rounded-lg bg-surface p-4 text-left ${tall ? "min-h-[148px] flex-col" : "flex-row-reverse items-center"}`}>
      <span className="flex">
        {s.masters.slice(0, 4).map((m, i) => (
          <span key={m.id} className={`rounded-full border-2 border-surface ${i ? "-ml-3" : ""}`}>
            <Avatar name={m.name} photo={m.photo} size={34} index={i} />
          </span>
        ))}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[20px] font-bold leading-6">{t("s.home.all")}</span>
        <span className="t-footnote text-text-muted">
          {t.plural("s.services.count", s.services.length)}, {t.plural("s.home.masters", s.masters.length)}
        </span>
      </span>
    </button>
  );
}

function Categories({ s }: { s: SalonDto }) {
  const t = useT();
  const min = minPriceByCategory(s);
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {[...s.categories]
        .sort((a, b) => a.sort - b.sort)
        .map((c) => (
          <ServiceTile key={c.id} icon={iconFor(c.icon)} name={c.name[t.lang]} from={t("s.home.from", { price: price(min.get(c.id) ?? 0, t.lang) })} onClick={() => startBooking({ focusCategory: c.id })} />
        ))}
    </div>
  );
}
