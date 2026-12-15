// The pro's card (F-A6): form, working hours, invite, «Майстер не може працювати». `new` in the route = a new pro.
import { CalendarClock, ChevronRight, CircleSlash, UserPlus, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { AdminCatalogDto, AdminMasterDto } from "../../../../shared/types";
import { useCatalog, useSaveItem, useUpcoming, type MasterBody } from "../../api/catalog";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { MainButton } from "../../components/MainButton";
import { Notice } from "../../components/Notice";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { Toggle } from "../../components/Toggle";
import { back, forward } from "../../lib/nav";
import { useT } from "../../texts";
import { DeleteSheet } from "./DeleteSheet";
import { InviteBody } from "./InviteBody";

export function MasterCard({ id }: { id: string }) {
  const t = useT();
  const catalog = useCatalog();
  const c = catalog.data;
  const master = id === "new" ? null : c?.masters.find((m) => m.id === id);
  return (
    <Screen onBack={() => back("/admin/masters")}>
      {catalog.error && !c ? (
        <ScreenError error={catalog.error} onRetry={() => catalog.refetch()} />
      ) : !c ? (
        <div className="flex flex-col gap-3 px-4 pt-4">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      ) : master === undefined ? (
        <EmptyState icon={CircleSlash} text={t("e.version")} action={{ label: t("adm.ms.title"), onClick: () => back("/admin/masters") }} />
      ) : (
        <MasterForm key={id} master={master} catalog={c} />
      )}
    </Screen>
  );
}

function MasterForm({ master, catalog }: { master: AdminMasterDto | null; catalog: AdminCatalogDto }) {
  const t = useT();
  const lang = t.lang;
  const save = useSaveItem<MasterBody>("masters");
  const [name, setName] = useState(master?.name ?? "");
  const [titleUk, setTitleUk] = useState(master?.title.uk ?? "");
  const [titleEn, setTitleEn] = useState(master && master.title.en !== master.title.uk ? master.title.en : "");
  const [services, setServices] = useState<string[]>(master?.serviceIds ?? []);
  const [visible, setVisible] = useState(master?.visible ?? true);
  const [sheet, setSheet] = useState<"invite" | "delete" | null>(null);

  const hiding = master !== null && master.visible && !visible;
  const upcoming = useUpcoming("masters", master?.id ?? null, hiding);
  const path = master ? `/admin/masters/${encodeURIComponent(master.id)}` : "";

  const submit = (show = visible) =>
    save.mutate(
      { id: master?.id ?? null, body: { name, titleUk, titleEn, serviceIds: services, visible: show } },
      {
        onSuccess: (r) => {
          if (master) {
            toast("success", t("t.adm.saved"));
            back("/admin/masters");
          } else {
            toast("success", t("t.ms.created"));
            forward(`/admin/masters/${encodeURIComponent(r.id)}/hours`, { replace: true });
          }
        },
      },
    );
  const toggle = (id: string) => setServices(services.includes(id) ? services.filter((x) => x !== id) : [...services, id]);

  return (
    <div className="flex flex-col gap-6 px-4 pb-6 pt-4">
      <header className="flex items-center gap-3">
        {master && <Avatar name={master.name} photo={master.photo} size={56} index={catalog.masters.indexOf(master)} />}
        <h1 className="t-display min-w-0 [overflow-wrap:anywhere]">{master?.name ?? t("adm.ms.new")}</h1>
      </header>

      {master && (
        <Card className="divide-y divide-border px-4">
          <LinkRow icon={CalendarClock} label={t("adm.ms.hours")} onClick={() => forward(`${path}/hours`)} />
          <LinkRow icon={CircleSlash} label={t("adm.ms.away")} onClick={() => forward(`${path}/away`)} />
          <LinkRow icon={UserPlus} label={t("adm.more.invite_master")} onClick={() => setSheet("invite")} />
        </Card>
      )}

      <section className="flex flex-col gap-4">
        <TextField label={t("adm.ms.name")} value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <TextField label={t("adm.ms.title_uk")} value={titleUk} maxLength={80} onChange={(e) => setTitleUk(e.target.value)} />
        <TextField label={t("adm.ms.title_en")} value={titleEn} maxLength={80} onChange={(e) => setTitleEn(e.target.value)} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="t-headline">{t("adm.ms.services")}</h2>
        {services.length === 0 && <Notice text={t("adm.ms.no_services")} />}
        {catalog.categories.map((cat) => {
          const list = catalog.services.filter((s) => s.categoryId === cat.id);
          return list.length === 0 ? null : (
            <div key={cat.id} className="flex flex-col gap-1.5">
              <span className="t-footnote font-semibold text-text-muted">{cat.name[lang]}</span>
              <div className="flex flex-wrap gap-2">
                {list.map((s) => (
                  <SlotChip key={s.id} wide label={s.name[lang]} selected={services.includes(s.id)} onClick={() => toggle(s.id)} />
                ))}
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex flex-col gap-3">
        <Toggle label={t("adm.ms.visible")} on={visible} onChange={setVisible} />
        {hiding && (upcoming.data ?? 0) > 0 && <Notice text={t.plural("adm.upcoming", upcoming.data ?? 0)} />}
      </div>
      {master && (
        <Button variant="danger" block onClick={() => setSheet("delete")}>
          {t("adm.delete")}
        </Button>
      )}

      <MainButton inPage text={t("adm.save")} disabled={!name.trim() || (hiding && upcoming.isLoading)} progress={save.isPending} onClick={() => submit()} />
      {master && (
        <>
          <BottomSheet open={sheet === "invite"} onClose={() => setSheet(null)} title={t("adm.more.invite_master")}>
            <InviteBody role="master" masters={[master]} />
          </BottomSheet>
          <DeleteSheet
            open={sheet === "delete"}
            kind="masters"
            id={master.id}
            name={master.name}
            onHide={master.visible ? () => submit(false) : null}
            onDeleted={() => back("/admin/masters")}
            onClose={() => setSheet(null)}
          />
        </>
      )}
    </div>
  );
}

export function LinkRow({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 text-left">
      <Icon size={20} className="shrink-0 text-accent" aria-hidden="true" />
      <span className="t-body flex-1 font-semibold">{label}</span>
      <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
    </button>
  );
}
