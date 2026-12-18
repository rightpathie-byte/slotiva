// The service form (F-A5). Bookings keep their own name and price, so an edit never changes them (E9).
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { SERVICE_PAYMENT_MODES } from "../../../../shared/constants";
import type { AdminCatalogDto, AdminServiceDto } from "../../../../shared/types";
import { useSaveItem, useUpcoming, type ServiceBody } from "../../api/catalog";
import { Button } from "../../components/Button";
import { Notice } from "../../components/Notice";
import { SlotChip } from "../../components/SlotChip";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { Toggle } from "../../components/Toggle";
import { parsePrice, priceInput } from "../../lib/catalogForm";
import { duration } from "../../lib/format";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";
import { DeleteSheet } from "./DeleteSheet";
import { IconPicker } from "./IconPicker";

const LABEL = "t-footnote font-semibold text-text-muted";
const STEP_BTN = "pressable flex h-11 w-11 items-center justify-center rounded-full bg-fill text-tint-accent disabled:opacity-40";

interface Props {
  item: AdminServiceDto | null;
  categoryId?: string;
  catalog: AdminCatalogDto;
  onClose: () => void;
}

export function ServiceForm({ item, categoryId, catalog, onClose }: Props) {
  const t = useT();
  const lang = t.lang;
  const save = useSaveItem<ServiceBody>("services");
  const [cat, setCat] = useState(item?.categoryId ?? categoryId ?? catalog.categories[0]?.id ?? "");
  const [nameUk, setNameUk] = useState(item?.name.uk ?? "");
  const [nameEn, setNameEn] = useState(item && item.name.en !== item.name.uk ? item.name.en : "");
  const [cost, setCost] = useState(item ? priceInput(item.priceMinor) : "");
  const [min, setMin] = useState(item?.durationMin ?? 60);
  const [payment, setPayment] = useState(item?.paymentMode ?? "inherit");
  const [icon, setIcon] = useState(item?.icon ?? catalog.categories.find((c) => c.id === cat)?.icon ?? catalog.icons[0] ?? "sparkles");
  const [visible, setVisible] = useState(item?.visible ?? true);
  const [deleting, setDeleting] = useState(false);

  const hiding = item !== null && item.visible && !visible;
  const upcoming = useUpcoming("services", item?.id ?? null, hiding);
  const priceMinor = parsePrice(cost);

  const submit = (show = visible) => {
    if (priceMinor === null) return;
    const hidden = item !== null && item.visible && !show;
    save.mutate(
      { id: item?.id ?? null, body: { categoryId: cat, nameUk, nameEn, priceMinor, durationMin: min, paymentMode: payment, icon, visible: show } },
      {
        onSuccess: () => {
          const n = upcoming.data ?? 0;
          toast("success", !hidden ? t("t.adm.saved") : n > 0 ? t.plural("t.svc.hidden_n", n) : t("t.svc.hidden"));
          onClose();
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>{t("adm.svc.category")}</span>
        <div className="flex flex-wrap gap-2">
          {catalog.categories.map((c) => (
            <SlotChip key={c.id} wide label={c.name[lang]} selected={c.id === cat} onClick={() => setCat(c.id)} />
          ))}
        </div>
      </div>
      <TextField label={t("adm.svc.name_uk")} value={nameUk} maxLength={80} onChange={(e) => setNameUk(e.target.value)} />
      <div className="flex flex-col gap-1.5">
        <TextField label={t("adm.svc.name_en")} value={nameEn} maxLength={80} onChange={(e) => setNameEn(e.target.value)} />
        <p className="t-footnote text-text-muted">{t("adm.svc.name_en.hint")}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <TextField label={t("adm.svc.price")} inputMode="decimal" autoComplete="off" value={cost} maxLength={10} onChange={(e) => setCost(e.target.value)} />
        {cost !== "" && priceMinor === null && <p className="t-footnote text-err-text">{t("adm.svc.price.bad")}</p>}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className={LABEL}>{t("adm.svc.duration")}</span>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t("adm.less")} className={STEP_BTN} disabled={min <= 15} onClick={() => (haptic.select(), setMin(min - 15))}>
            <Minus size={18} aria-hidden="true" />
          </button>
          <span className="t-body tnum min-w-28 text-center font-semibold">{duration(min, lang)}</span>
          <button type="button" aria-label={t("adm.more_min")} className={STEP_BTN} disabled={min >= 480} onClick={() => (haptic.select(), setMin(min + 15))}>
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>{t("adm.svc.payment")}</span>
        <div className="flex flex-wrap gap-2">
          {SERVICE_PAYMENT_MODES.map((m) => (
            <SlotChip key={m} wide label={t(`adm.pay.${m}`)} selected={m === payment} onClick={() => setPayment(m)} />
          ))}
        </div>
      </div>
      <IconPicker label={t("adm.svc.icon")} icons={catalog.icons} value={icon} onPick={setIcon} />
      <Toggle label={t("adm.svc.visible")} on={visible} onChange={setVisible} />
      {hiding && (upcoming.data ?? 0) > 0 && <Notice text={t.plural("adm.upcoming", upcoming.data ?? 0)} />}
      <Button size="lg" block disabled={!nameUk.trim() || priceMinor === null || !cat || (hiding && upcoming.isLoading)} loading={save.isPending} onClick={() => submit()}>
        {t("adm.save")}
      </Button>
      {item && (
        <>
          <Button variant="danger" block onClick={() => setDeleting(true)}>
            {t("adm.delete")}
          </Button>
          <DeleteSheet
            open={deleting}
            kind="services"
            id={item.id}
            name={item.name[lang]}
            onHide={item.visible ? () => submit(false) : null}
            onDeleted={onClose}
            onClose={() => setDeleting(false)}
          />
        </>
      )}
    </div>
  );
}
