// S-HOME (artboard B): cover 184 → salon card at −40 → ticket of the nearest booking → «repeat last visit» →
// 2×2 category tiles → «Записатися» above the tab bar. Demo: style capsule on the cover (temporary, until stage 10).
import { ArrowRight, Check, ChevronDown, MapPin, RotateCcw, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { THEMES, type ThemeId } from "../../../../shared/types";
import { useMe, useMyBookings, useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { iconFor } from "../../components/icons";
import { Dock } from "../../components/Dock";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { ServiceTile } from "../../components/ServiceTile";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { TicketCard } from "../../components/TicketCard";
import { bookingServices, mapsUrl, minPriceByCategory, pickServices, salonRating, servicesShort } from "../../lib/booking";
import { resetDraft, restorableDraft, type Draft } from "../../lib/draft";
import { dateShort, price, rating, time } from "../../lib/format";
import { forward } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";
import { currentTheme, setThemeOverride } from "../../theme/applyTelegramTheme";
import { useThemeId } from "../../theme/useTheme";
import { startRebook, startReschedule } from "./MyBookings";

export function Home() {
  const t = useT();
  const salon = useSalon();
  const me = useMe();
  const upcoming = useMyBookings("upcoming");
  const past = useMyBookings("past");
  const [styleOpen, setStyleOpen] = useState(false);
  const theme = useThemeId();
  // E8: an unfinished booking (≤ 30 min) is offered here, never opened by itself (decision #51).
  const [resume, setResume] = useState<Draft | null>(null);
  useEffect(() => {
    let alive = true;
    restorableDraft().then((d) => alive && setResume(d));
    return () => {
      alive = false;
    };
  }, []);

  if (salon.error) {
    return (
      <Screen>
        <ScreenError error={salon.error} onRetry={() => salon.refetch()} />
        <TabBar />
      </Screen>
    );
  }

  const s = salon.data;
  const lang = t.lang;
  const next = upcoming.data?.[0];
  const last = past.data?.find((b) => b.status === "completed");
  const r = s ? salonRating(s) : null;
  const route = s ? mapsUrl(s) : null;
  const minPrice = s ? minPriceByCategory(s) : new Map<string, number>();
  const tiles = s ? [...s.categories].sort((a, b) => a.sort - b.sort).slice(0, 4) : [];

  const startBooking = (patch: Parameters<typeof resetDraft>[0] = {}) => {
    resetDraft(patch);
    forward("/book/services");
  };

  return (
    <Screen className="!pt-0">
      {/* Cover */}
      <div className="relative h-[calc(184px+var(--safe-top))]">
        {s?.cover ? (
          <img src={s.cover} alt="" className="absolute inset-0 h-full w-full rounded-b-[28px] object-cover" />
        ) : (
          <div className={`absolute inset-0 flex items-center justify-center rounded-b-[28px] bg-[var(--cover)] text-cover-text ${s ? "" : "skeleton"}`}>
            {s && <span className="t-title px-6 text-center">{s.name}</span>}
          </div>
        )}
        {me.data?.mode === "demo" && (
          <button
            type="button"
            onClick={() => setStyleOpen(true)}
            className="pressable absolute left-4 top-[calc(12px+var(--safe-top))] flex h-8 items-center gap-1.5 rounded-full bg-cover-chip px-3 t-footnote font-semibold text-text"
          >
            {t("s.home.style", { theme: t(`theme.${theme}`) })}
            <ChevronDown size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Salon card */}
      <div className="relative mx-4 -mt-10 flex flex-col gap-1.5 rounded-xl bg-surface px-[18px] py-4 shadow-card">
        {s ? (
          <>
            <h1 className="t-display line-clamp-2">{s.name}</h1>
            {!r && s.tagline[lang] && <p className="t-footnote line-clamp-2 text-text-muted">{s.tagline[lang]}</p>}
            <div className="flex items-center justify-between gap-3 t-footnote">
              {r && (
                <span className="flex shrink-0 items-center gap-1 font-semibold">
                  <Star size={15} className="fill-star text-star" aria-hidden="true" />
                  <span className="tnum">{rating(r.avg, lang)}</span>
                  <span className="font-normal text-text-muted">· {t.plural("s.home.reviews", r.count)}</span>
                </span>
              )}
              {s.address && route && (
                <button type="button" onClick={() => openLink(route)} className={`flex min-w-0 items-center gap-1 font-semibold text-accent ${r ? "" : "-ml-0.5"}`}>
                  <MapPin size={15} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{s.address[lang]}</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-4 w-full" />
          </>
        )}
      </div>

      <div className="flex flex-col gap-4 px-4 pt-4">
        {next && s && (
          <TicketCard
            label={t("s.home.ticket")}
            when={`${dateShort(next.startAt, s.timezone, lang)} · ${time(next.startAt, s.timezone, lang)}`}
            details={`${bookingServices(next, lang)} · ${next.masterName}`}
            actionText={t("s.home.reschedule")}
            onOpen={() => forward("/my")}
            onAction={Date.now() < next.cancelDeadlineAt ? () => startReschedule(next, s) : undefined}
          />
        )}

        {resume?.step && s && pickServices(s, resume.services).length > 0 && (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              if (resume.step) forward(resume.step);
            }}
            className="pressable flex items-center gap-3 rounded-lg border border-accent bg-surface px-4 py-3 text-left"
          >
            <span className="t-callout line-clamp-2 min-w-0 flex-1 font-semibold">
              {t("s.home.continue", { services_short: servicesShort(pickServices(s, resume.services).map((x) => x.name[lang])) })}
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
              <ArrowRight size={18} aria-hidden="true" />
            </span>
          </button>
        )}

        {last && s && !next && (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              startRebook(last, s);
            }}
            className="pressable flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-left"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-soft text-accent">
              <RotateCcw size={18} aria-hidden="true" />
            </span>
            <span className="t-callout line-clamp-2 font-semibold">{t("s.home.repeat", { services_short: bookingServices(last, lang) })}</span>
          </button>
        )}

        <section className="flex flex-col gap-2.5">
          <h2 className="t-title">{t("s.home.section")}</h2>
          <div className="grid grid-cols-2 gap-2.5">
            {s
              ? tiles.map((c) => (
                  <ServiceTile
                    key={c.id}
                    icon={iconFor(c.icon)}
                    name={c.name[lang]}
                    from={t("s.home.from", { price: price(minPrice.get(c.id) ?? 0, lang) })}
                    onClick={() => startBooking({ focusCategory: c.id })}
                  />
                ))
              : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[84px] rounded-lg" />)}
          </div>
        </section>

        <p className="pb-2 pt-1 text-center t-footnote text-text-muted">{t("s.home.footer")}</p>
      </div>

      {/* «Записатися» pinned above the tab bar */}
      <div className="h-[76px]" />
      <Dock>
      <div className="fixed inset-x-0 bottom-[calc(64px+var(--safe-bottom))] z-10 px-4 pb-3 pt-2">
        <Button size="lg" block onClick={() => startBooking()}>
          {t("s.home.cta")}
        </Button>
      </div>
      </Dock>
      <TabBar />

      <BottomSheet open={styleOpen} onClose={() => setStyleOpen(false)} title={t("s.home.style_title")}>
        <div className="flex flex-col gap-2">
          {THEMES.map((id: ThemeId) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                haptic.medium();
                setThemeOverride(id === me.data?.salon.theme ? null : id);
                setStyleOpen(false);
              }}
              className="pressable flex h-14 items-center justify-between rounded-md border border-border px-4 t-body font-semibold"
            >
              {t(`theme.${id}`)}
              {currentTheme() === id && <Check size={20} className="text-accent" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </BottomSheet>
    </Screen>
  );
}
