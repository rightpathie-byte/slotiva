// S-ADM-SERVICES (F-A5, A-05): services by category, order by dragging, forms in bottom sheets.
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import type { AdminCatalogDto, AdminServiceDto, CategoryDto } from "../../../../shared/types";
import { useCatalog, useSaveOrder } from "../../api/catalog";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { iconFor } from "../../components/icons";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SortableList } from "../../components/SortableList";
import { mergeOrder } from "../../lib/catalogForm";
import { duration, price } from "../../lib/format";
import { back } from "../../lib/nav";
import { useT } from "../../texts";
import { CategoryForm } from "./CategoryForm";
import { ServiceForm } from "./ServiceForm";

type Editing = { what: "service"; item: AdminServiceDto | null; categoryId?: string } | { what: "category"; item: CategoryDto | null };

export function Services() {
  const t = useT();
  const catalog = useCatalog();
  const [editing, setEditing] = useState<Editing | null>(null);
  const c = catalog.data;
  const close = () => setEditing(null);
  return (
    <Screen onBack={() => back("/admin/more")}>
      <div className="flex flex-col gap-6 px-4 pb-10 pt-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="t-display">{t("adm.svc.title")}</h1>
          {c && c.categories.length > 0 && (
            <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => setEditing({ what: "service", item: null })}>
              {t("adm.svc.add")}
            </Button>
          )}
        </header>
        {catalog.error && !c ? (
          <ScreenError error={catalog.error} onRetry={() => catalog.refetch()} />
        ) : !c ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-48 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
        ) : (
          <>
            {c.categories.map((cat) => (
              <CategoryBlock key={cat.id} cat={cat} catalog={c} onEdit={setEditing} />
            ))}
            <Button variant="soft" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setEditing({ what: "category", item: null })}>
              {t("adm.cat.new")}
            </Button>
          </>
        )}
      </div>
      <BottomSheet open={editing?.what === "service"} onClose={close} title={editing?.item ? undefined : t("adm.svc.new")}>
        {editing?.what === "service" && c && <ServiceForm key={editing.item?.id ?? "new"} item={editing.item} categoryId={editing.categoryId} catalog={c} onClose={close} />}
      </BottomSheet>
      <BottomSheet open={editing?.what === "category"} onClose={close} title={editing?.item ? t("adm.cat.edit") : t("adm.cat.new")}>
        {editing?.what === "category" && c && <CategoryForm key={editing.item?.id ?? "new"} item={editing.item} catalog={c} onClose={close} />}
      </BottomSheet>
    </Screen>
  );
}

function CategoryBlock({ cat, catalog, onEdit }: { cat: CategoryDto; catalog: AdminCatalogDto; onEdit: (e: Editing) => void }) {
  const t = useT();
  const lang = t.lang;
  const order = useSaveOrder("services");
  const list = catalog.services.filter((s) => s.categoryId === cat.id);
  const Icon = iconFor(cat.icon);
  return (
    <section className="flex flex-col gap-2">
      <button type="button" onClick={() => onEdit({ what: "category", item: cat })} className="flex min-h-11 items-center gap-2 text-left">
        <Icon size={20} className="shrink-0 text-accent" aria-hidden="true" />
        <h2 className="t-headline min-w-0 truncate">{cat.name[lang]}</h2>
        <Pencil size={15} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <Card className="overflow-hidden px-4">
        {list.length === 0 && <p className="t-callout py-3.5 text-text-muted">{t("adm.cat.empty")}</p>}
        <SortableList items={list} handleLabel={t("adm.drag")} onOrder={(ids) => order.mutate(mergeOrder(catalog.services.map((s) => s.id), ids))}>
          {(s) => (
            <button type="button" onClick={() => onEdit({ what: "service", item: s })} className={`flex w-full flex-col gap-0.5 py-3 text-left ${s.visible ? "" : "opacity-60"}`}>
              <span className="t-body line-clamp-2 font-semibold">{s.name[lang]}</span>
              <span className="t-footnote tnum text-text-muted">
                {duration(s.durationMin, lang)} · {price(s.priceMinor, lang)}
                {!s.visible && ` · ${t("adm.hidden")}`}
              </span>
            </button>
          )}
        </SortableList>
      </Card>
      <Button variant="ghost" className="self-start" icon={<Plus size={18} aria-hidden="true" />} onClick={() => onEdit({ what: "service", item: null, categoryId: cat.id })}>
        {t("adm.svc.add")}
      </Button>
    </section>
  );
}
