// S-ADM-CLIENTS (A-12): search by name or phone; a tap opens the card.
import { Ban, ChevronRight, UsersRound } from "lucide-react";
import { useState } from "react";
import { useClientSearch } from "../../api/admin";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { TextField } from "../../components/TextField";
import { back, forward } from "../../lib/nav";
import { useDebounced } from "../../lib/useDebounced";
import { useT } from "../../texts";

export function Clients() {
  const t = useT();
  const [q, setQ] = useState("");
  const search = useDebounced(q.trim());
  const found = useClientSearch(search, true);
  return (
    <Screen onBack={() => back("/admin")}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <h1 className="t-display">{t("adm.tab.clients")}</h1>
        <TextField label={t("adm.new.search")} type="search" autoComplete="off" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
        {found.error && !found.data ? (
          <ScreenError error={found.error} onRetry={() => found.refetch()} />
        ) : !found.data ? (
          <Skeleton className="h-56 w-full rounded-lg" />
        ) : found.data.length === 0 ? (
          search ? (
            <p className="t-body text-text-muted">{t("adm.new.none")}</p>
          ) : (
            <EmptyState icon={UsersRound} text={t("adm.cl.empty")} />
          )
        ) : (
          <Card className="divide-y divide-border px-4">
            {found.data.map((c) => (
              <button key={c.id} type="button" onClick={() => forward(`/admin/clients/${encodeURIComponent(c.id)}`)} className="flex w-full items-center gap-3 py-3 text-left">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body truncate font-semibold">{c.name}</span>
                  <span className="t-footnote tnum truncate text-text-muted">{[c.phone, t.plural("adm.b.visits", c.visits), c.noShows > 0 ? t.plural("adm.b.no_shows", c.noShows) : null].filter(Boolean).join(" · ")}</span>
                </span>
                {c.blocked && <Ban size={18} className="shrink-0 text-err-text" aria-label={t("adm.cl.blocked")} />}
                <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
              </button>
            ))}
          </Card>
        )}
      </div>
      <TabBar kind="admin" />
    </Screen>
  );
}
