// S-ADM-MASTERS (F-A6, A-06): the list of pros, order by dragging; a tap opens the pro's card.
import { Plus } from "lucide-react";
import { useCatalog, useSaveOrder } from "../../api/catalog";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SortableList } from "../../components/SortableList";
import { back, forward } from "../../lib/nav";
import { useT } from "../../texts";

export function Masters() {
  const t = useT();
  const catalog = useCatalog();
  const order = useSaveOrder("masters");
  const masters = catalog.data?.masters;
  return (
    <Screen onBack={() => back("/admin/more")}>
      <div className="flex flex-col gap-5 px-4 pb-10 pt-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="t-display">{t("adm.ms.title")}</h1>
          <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => forward("/admin/masters/new")}>
            {t("adm.ms.add")}
          </Button>
        </header>
        {catalog.error && !masters ? (
          <ScreenError error={catalog.error} onRetry={() => catalog.refetch()} />
        ) : !masters ? (
          <Skeleton className="h-72 w-full rounded-lg" />
        ) : (
          <Card className="overflow-hidden px-4">
            <SortableList items={masters} handleLabel={t("adm.drag")} onOrder={(ids) => order.mutate(ids)}>
              {(m) => (
                <button type="button" onClick={() => forward(`/admin/masters/${encodeURIComponent(m.id)}`)} className={`flex w-full items-center gap-3 py-3 text-left ${m.visible ? "" : "opacity-60"}`}>
                  <Avatar name={m.name} photo={m.photo} size={44} index={masters.indexOf(m)} />
                  <span className="flex min-w-0 flex-col">
                    <span className="t-body truncate font-semibold">{m.name}</span>
                    <span className="t-footnote truncate text-text-muted">{[m.visible ? null : t("adm.ms.hidden"), m.title[t.lang], t.plural("adm.ms.services", m.serviceIds.length)].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              )}
            </SortableList>
          </Card>
        )}
      </div>
    </Screen>
  );
}
