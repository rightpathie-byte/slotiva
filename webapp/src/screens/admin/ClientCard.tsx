// The client's card (A-12): contact, counters, spent, bookings, reviews; block / unblock / reset counters.
import { Star, UserRound } from "lucide-react";
import { useState } from "react";
import { useClientAction, useClientCard } from "../../api/catalog";
import { ApiError } from "../../api/client";
import { useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Notice } from "../../components/Notice";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { SummaryRow } from "../../components/SummaryRow";
import { dateShort, price, time } from "../../lib/format";
import { back } from "../../lib/nav";
import { useT } from "../../texts";
import { ContactLinks } from "./BookingSheet";

export function ClientCard({ id }: { id: string }) {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const card = useClientCard(id);
  const act = useClientAction(id);
  const [asking, setAsking] = useState<"block" | "reset-counters" | null>(null);
  const leave = () => back("/admin/clients");

  if (!card.data) {
    const missing = card.error instanceof ApiError && card.error.code === "NOT_FOUND";
    return (
      <Screen onBack={leave}>
        {missing ? (
          <EmptyState icon={UserRound} text={t("adm.new.none")} action={{ label: t("adm.tab.clients"), onClick: leave }} />
        ) : card.error ? (
          <ScreenError error={card.error} onRetry={() => card.refetch()} />
        ) : (
          <div className="flex flex-col gap-2.5 px-3 pt-3">
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-56 w-full rounded-lg" />
          </div>
        )}
      </Screen>
    );
  }
  const { client: c, spentMinor, bookings, reviews } = card.data;
  const counted = c.noShows + c.lateCancels > 0;
  const run = (action: "block" | "unblock" | "reset-counters") => act.mutate(action, { onSettled: () => setAsking(null) });
  return (
    <Screen onBack={leave}>
      <div className="flex flex-col gap-2.5 px-3 pb-10 pt-3">
        <header className="flex flex-col gap-1 px-2 pb-0.5">
          <h1 className="t-display [overflow-wrap:anywhere]">{c.name}</h1>
          {c.phone && <span className="t-callout tnum text-text-muted">{c.phone}</span>}
          {!c.hasTelegram && <span className="t-footnote text-text-muted">{t("adm.cl.phone_only")}</span>}
          {c.blocked && <span className="t-footnote font-semibold text-err-text">{t("adm.cl.blocked")}</span>}
        </header>
        {c.botBlocked && <Notice text={t("adm.cl.bot_blocked")} />}
        <ContactLinks phone={c.phone} username={c.username} />

        <Card className="divide-y divide-border px-4 py-1">
          <SummaryRow label={t("adm.cl.visits")} value={<span className="tnum">{c.visits}</span>} />
          <SummaryRow label={t("adm.cl.spent")} value={<span className="tnum">{price(spentMinor, lang)}</span>} />
          <SummaryRow label={t("adm.cl.no_shows")} value={<span className="tnum">{c.noShows}</span>} />
          <SummaryRow label={t("adm.cl.late")} value={<span className="tnum">{c.lateCancels}</span>} />
        </Card>
        {/* Demo: a made-up client has nothing to change. */}
        {!c.synthetic && <div className="flex flex-wrap gap-2.5">
          {counted && (
            <Button size="lg" variant="soft" className="flex-1" disabled={act.isPending} onClick={() => setAsking("reset-counters")}>
              {t("adm.cl.reset")}
            </Button>
          )}
          {c.blocked ? (
            <Button size="lg" className="flex-1" loading={act.isPending} onClick={() => run("unblock")}>
              {t("adm.cl.unblock")}
            </Button>
          ) : (
            <Button size="lg" variant="danger" className="flex-1" disabled={act.isPending} onClick={() => setAsking("block")}>
              {t("adm.cl.block")}
            </Button>
          )}
        </div>}

        {bookings.length > 0 && (
          <section className="flex flex-col gap-2.5 pt-1.5">
            <h2 className="t-headline px-2">{t("adm.cl.bookings")}</h2>
            <Card className="divide-y divide-border px-4">
              {bookings.map((b) => (
                <div key={b.id} className="flex items-start justify-between gap-3 py-3">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="t-callout tnum font-semibold">
                      {dateShort(b.startAt, tz, lang)}, {time(b.startAt, tz, lang)}
                    </span>
                    <span className="t-footnote text-text-muted">
                      {[b.services.map((s) => s[lang]).join(", "), b.masterName].filter(Boolean).join(" · ")} · <span className="tnum">{price(b.totalMinor, lang)}</span>
                    </span>
                  </span>
                  <StatusBadge status={b.status} />
                </div>
              ))}
            </Card>
          </section>
        )}
        {reviews.length > 0 && (
          <section className="flex flex-col gap-2.5 pt-1.5">
            <h2 className="t-headline px-2">{t("adm.cl.reviews")}</h2>
            <Card className="divide-y divide-border px-4">
              {reviews.map((r) => (
                <div key={r.id} className="flex flex-col gap-1 py-3">
                  <span className="t-footnote tnum flex items-center gap-1 text-text-muted">
                    <Star size={14} className="text-accent" aria-hidden="true" />
                    <span className="min-w-0">{[r.rating, r.masterName, dateShort(r.createdAt, tz, lang)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {r.comment && <p className="t-callout [overflow-wrap:anywhere]">{r.comment}</p>}
                </div>
              ))}
            </Card>
          </section>
        )}
      </div>
      <BottomSheet open={asking !== null} onClose={() => setAsking(null)}>
        <div className="flex flex-col gap-4">
          <p className="t-body px-2">{t(asking === "reset-counters" ? "d.cl.reset" : "d.cl.block", { client: c.name })}</p>
          <Button size="lg" variant={asking === "reset-counters" ? "primary" : "danger"} block loading={act.isPending} onClick={() => asking && run(asking)}>
            {t(asking === "reset-counters" ? "adm.cl.reset" : "adm.cl.block")}
          </Button>
          <Button size="lg" variant="soft" block onClick={() => setAsking(null)}>
            {t("d.keep")}
          </Button>
        </div>
      </BottomSheet>
    </Screen>
  );
}
