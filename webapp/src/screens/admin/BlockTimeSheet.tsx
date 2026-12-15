// F-A4: close a master's time (training, errands). Bookings inside must be moved or cancelled first (server: HAS_BOOKINGS).
import { useEffect, useState } from "react";
import type { AdminMasterDto } from "../../../../shared/types";
import { hm, localToUtc, minutesToHm, utcToLocal } from "../../../../src/core/time";
import { useBlockTime } from "../../api/admin";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { SlotChip } from "../../components/SlotChip";
import { TextField } from "../../components/TextField";
import { todayIn } from "../../lib/format";
import { useT } from "../../texts";

export interface BlockPreset {
  masterId?: string;
  startAt?: number;
}

interface Props {
  preset: BlockPreset | null;
  masters: AdminMasterDto[];
  tz: string;
  onClose: () => void;
}

export function BlockTimeSheet({ preset, masters, tz, onClose }: Props) {
  const t = useT();
  const block = useBlockTime();
  const [masterId, setMasterId] = useState("");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("13:00");
  const [to, setTo] = useState("14:00");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!preset) return;
    const at = preset.startAt ? utcToLocal(preset.startAt, tz) : null;
    setMasterId(preset.masterId ?? masters[0]?.id ?? "");
    setDate(at?.date ?? todayIn(tz));
    const start = at?.minute ?? 13 * 60;
    setFrom(minutesToHm(start));
    setTo(minutesToHm(Math.min(start + 60, 23 * 60 + 45)));
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const filled = masterId && date && from && to;
  const wrong = !!filled && hm(to) <= hm(from);
  const submit = () =>
    block.mutate({ masterId, startAt: localToUtc(date, hm(from), tz), endAt: localToUtc(date, hm(to), tz), ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: onClose });

  return (
    <BottomSheet open={preset !== null} onClose={onClose} title={t("adm.block.title")}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {masters.map((m) => (
            <SlotChip key={m.id} wide label={m.name} selected={m.id === masterId} onClick={() => setMasterId(m.id)} />
          ))}
        </div>
        <TextField label={t("adm.block.date")} type="date" min={todayIn(tz)} value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={t("adm.block.from")} type="time" step={900} value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField label={t("adm.block.to")} type="time" step={900} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {wrong && <p className="t-footnote text-err-text">{t("adm.block.bad")}</p>}
        <TextField label={t("adm.block.reason")} maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button size="lg" block disabled={!filled || wrong} loading={block.isPending} onClick={submit}>
          {t("adm.block.title")}
        </Button>
      </div>
    </BottomSheet>
  );
}
