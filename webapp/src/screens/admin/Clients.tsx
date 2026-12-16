// S-ADM-CLIENTS (A-12): search by name or phone; a tap opens the card.
import { Ban, TriangleAlert, UsersRound } from "lucide-react";
import { useState } from "react";
import { useClientSearch } from "../../api/admin";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Chevron } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { SearchField } from "../../components/TextField";
import { forward } from "../../lib/nav";
import { useDebounced } from "../../lib/useDebounced";
import { useT } from "../../texts";

const BADGE = "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-bold leading-4";

export function Clients() {
  const t = useT();
  const [q, setQ] = useState("");
  const search = useDebounced(q.trim());
  const found = useClientSearch(search, true);
  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <StepHeader title={t("adm.tab.clients")} />
        <SearchField label={t("adm.new.search")} value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
        {found.error && !found.data ? (
          <ScreenError error={found.error} onRetry={() => found.refetch()} />
        ) : !found.data ? (
          <Skeleton className="h-56 w-full rounded-lg" />
        ) : found.data.length === 0 ? (
          search ? (
            <p className="t-body px-2 text-text-muted">{t("adm.new.none")}</p>
          ) : (
            <EmptyState icon={UsersRound} text={t("adm.cl.empty")} />
          )
        ) : (
          <Card className="divide-y divide-border px-4">
            {found.data.map((c) => (
              <button key={c.id} type="button" onClick={() => forward(`/admin/clients/${encodeURIComponent(c.id)}`)} className="pressable flex min-h-[70px] w-full items-center gap-3.5 py-2 text-left">
                <span className="t-headline flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-tint text-tint-accent" aria-hidden="true">
                  {c.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-headline truncate">{c.name}</span>
                  <span className="t-callout tnum truncate text-text-muted">{[t.plural("adm.b.visits", c.visits), c.phone].filter(Boolean).join(" · ")}</span>
                </span>
                {c.blocked ? (
                  <span className={`${BADGE} bg-err-bg text-err-text`}>
                    <Ban size={14} strokeWidth={2.4} aria-hidden="true" />
                    {t("adm.cl.blocked")}
                  </span>
                ) : c.noShows > 0 ? (
                  <span className={`${BADGE} bg-wait-bg text-wait-text`}>
                    <TriangleAlert size={14} strokeWidth={2.4} aria-hidden="true" />
                    {t.plural("adm.b.no_shows", c.noShows)}
                  </span>
                ) : (
                  <Chevron />
                )}
              </button>
            ))}
          </Card>
        )}
      </div>
      <TabBar kind="admin" />
    </Screen>
  );
}
