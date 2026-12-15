// A category of services: name in two languages and an icon. Only an empty one can be deleted.
import { useState } from "react";
import type { AdminCatalogDto, CategoryDto } from "../../../../shared/types";
import { staffErrorToast } from "../../api/admin";
import { useDeleteItem, useSaveItem, type CategoryBody } from "../../api/catalog";
import { Button } from "../../components/Button";
import { TextField } from "../../components/TextField";
import { useT } from "../../texts";
import { IconPicker } from "./IconPicker";

export function CategoryForm({ item, catalog, onClose }: { item: CategoryDto | null; catalog: AdminCatalogDto; onClose: () => void }) {
  const t = useT();
  const save = useSaveItem<CategoryBody>("categories");
  const remove = useDeleteItem("categories");
  const [nameUk, setNameUk] = useState(item?.name.uk ?? "");
  const [nameEn, setNameEn] = useState(item && item.name.en !== item.name.uk ? item.name.en : "");
  const [icon, setIcon] = useState(item?.icon ?? catalog.icons[0] ?? "sparkles");
  const full = item !== null && catalog.services.some((s) => s.categoryId === item.id);
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t("adm.svc.name_uk")} value={nameUk} maxLength={80} onChange={(e) => setNameUk(e.target.value)} />
      <TextField label={t("adm.svc.name_en")} value={nameEn} maxLength={80} onChange={(e) => setNameEn(e.target.value)} />
      <IconPicker label={t("adm.svc.icon")} icons={catalog.icons} value={icon} onPick={setIcon} />
      <Button size="lg" block disabled={!nameUk.trim()} loading={save.isPending} onClick={() => save.mutate({ id: item?.id ?? null, body: { nameUk, nameEn, icon } }, { onSuccess: onClose })}>
        {t("adm.save")}
      </Button>
      {item &&
        (full ? (
          <p className="t-footnote text-text-muted">{t("adm.cat.full")}</p>
        ) : (
          <Button variant="danger" block loading={remove.isPending} onClick={() => remove.mutate(item.id, { onSuccess: onClose, onError: (err) => staffErrorToast(err) })}>
            {t("adm.delete")}
          </Button>
        ))}
    </div>
  );
}
