// S-ADM-HOURS (F-A7, A-07): the pro's week with breaks, and exceptions by date. A change that would leave bookings
// outside working time is refused (E20) and points to «Майстер не може працювати».
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { TimeOffDto } from "../../../../shared/types";
import { dayRangeUtc, utcToLocal } from "../../../../src/core/time";
import { WEEKDAY_FULL } from "../../texts/formats";
import { staffErrorToast, useBlockTime, useOpenTime } from "../../api/admin";
import { useCatalog, useHours, useSaveHours } from "../../api/catalog";
import { ApiError } from "../../api/client";
import { useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { Toggle } from "../../components/Toggle";
import { formToWeek, switchDay, weekToForm, type DayInput } from "../../lib/catalogForm";
import { dateShort, timeRange, todayIn } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { useT } from "../../texts";

const busyCount = (err: unknown): number | null => (err instanceof ApiError && err.code === "HAS_BOOKINGS" ? Number((err.details as { n?: number }).n ?? 1) : null);

export function Hours({ id }: { id: string }) {
  const t = useT();
  const salon = useSalon();
  const catalog = useCatalog();
  const hours = useHours(id);
  const save = useSaveHours(id);
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const [days, setDays] = useState<DayInput[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  // The form starts from the saved week once; a background refresh does not wipe what is being typed.
  useEffect(() => {
    if (hours.data && !days) setDays(weekToForm(hours.data));
  }, [hours.data, days]);

  const card = `/admin/masters/${encodeURIComponent(id)}`;
  const week = days && formToWeek(days);
  const setDay = (i: number, patch: Partial<DayInput>) => setDays(days!.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const submit = () => {
    if (!week) return toast("error", t("adm.hr.bad"));
    save.mutate(week, {
      onSuccess: () => back(card),
      onError: (err) => {
        const n = busyCount(err);
        if (n === null) staffErrorToast(err);
        else setBusy(n);
      },
    });
  };

  return (
    <Screen onBack={() => back(card)}>
      <div className="flex flex-col gap-2.5 px-3 pb-6 pt-3">
        <StepHeader label={catalog.data?.masters.find((m) => m.id === id)?.name} title={t("adm.ms.hours")} />
        {hours.error && !hours.data ? (
          <ScreenError error={hours.error} onRetry={() => hours.refetch()} />
        ) : !days || !hours.data ? (
          <Skeleton className="h-96 w-full rounded-lg" />
        ) : (
          <>
            <Card className="divide-y divide-border px-4">
              {days.map((d, i) => (
                <Day key={i} name={WEEKDAY_FULL[t.lang][i] ?? ""} day={d} onSwitch={(on) => setDays(switchDay(days, i, on))} onChange={(p) => setDay(i, p)} />
              ))}
            </Card>
            {!week && <p className="t-footnote px-2 text-err-text">{t("adm.hr.bad")}</p>}
            <section className="flex flex-col gap-2.5 pt-1.5">
              <h2 className="t-headline px-2">{t("adm.hr.except")}</h2>
              {hours.data.timeOff.length === 0 ? (
                <p className="t-callout px-2 text-text-muted">{t("adm.hr.except.none")}</p>
              ) : (
                <Card className="divide-y divide-border px-4">
                  {hours.data.timeOff.map((o) => (
                    <OffRow key={o.id} off={o} tz={tz} />
                  ))}
                </Card>
              )}
              <Button size="lg" variant="soft" block icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>
                {t("adm.hr.except.add")}
              </Button>
            </section>
            <MainButton inPage text={t("adm.save")} progress={save.isPending} onClick={submit} />
          </>
        )}
      </div>
      <BottomSheet open={adding} onClose={() => setAdding(false)} title={t("adm.hr.except.add")}>
        {adding && (
          <OffForm
            masterId={id}
            tz={tz}
            onClose={() => setAdding(false)}
            onBusy={(n) => {
              setAdding(false);
              setBusy(n);
            }}
          />
        )}
      </BottomSheet>
      <BottomSheet open={busy !== null} onClose={() => setBusy(null)}>
        <div className="flex flex-col gap-4">
          <p className="t-body px-2">{t.plural("e.hours.busy", busy ?? 1)}</p>
          <Button size="lg" block onClick={() => forward(`${card}/away`)}>
            {t("adm.ms.away")}
          </Button>
          <Button size="lg" variant="soft" block onClick={() => setBusy(null)}>
            {t("d.keep")}
          </Button>
        </div>
      </BottomSheet>
    </Screen>
  );
}

function Day({ name, day, onSwitch, onChange }: { name: string; day: DayInput; onSwitch: (on: boolean) => void; onChange: (patch: Partial<DayInput>) => void }) {
  const t = useT();
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  const setBreak = (i: number, patch: Partial<DayInput["breaks"][number]>) => onChange({ breaks: day.breaks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  return (
    <div className="flex flex-col gap-3 py-3">
      <Toggle label={day.on ? label : `${label} · ${t("adm.hr.day_off")}`} on={day.on} onChange={onSwitch} />
      {day.on && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t("adm.block.from")} type="time" step={900} value={day.from} onChange={(e) => onChange({ from: e.target.value })} />
            <TextField label={t("adm.block.to")} type="time" step={900} value={day.to} onChange={(e) => onChange({ to: e.target.value })} />
          </div>
          {day.breaks.map((b, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-3">
                <TextField label={t("adm.hr.break")} type="time" step={900} value={b.from} onChange={(e) => setBreak(i, { from: e.target.value })} />
                <TextField label={t("adm.block.to")} type="time" step={900} value={b.to} onChange={(e) => setBreak(i, { to: e.target.value })} />
              </div>
              <button type="button" aria-label={t("adm.hr.remove")} className="flex h-12 w-11 shrink-0 items-center justify-center text-err-text" onClick={() => onChange({ breaks: day.breaks.filter((_, j) => j !== i) })}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ))}
          <Button variant="ghost" className="-ml-5 self-start" icon={<Plus size={18} aria-hidden="true" />} onClick={() => onChange({ breaks: [...day.breaks, { from: "14:00", to: "14:30" }] })}>
            {t("adm.hr.break")}
          </Button>
        </>
      )}
    </div>
  );
}

/** «пт, 19 груд» · «пт, 19 груд – нд, 21 груд» · «пт, 19 груд · 13:00–14:00». */
function OffRow({ off, tz }: { off: TimeOffDto; tz: string }) {
  const t = useT();
  const lang = t.lang;
  const open = useOpenTime();
  const wholeDays = utcToLocal(off.startAt, tz).minute === 0 && utcToLocal(off.endAt, tz).minute === 0;
  const first = dateShort(off.startAt, tz, lang);
  const last = dateShort(off.endAt - 1, tz, lang);
  const when = !wholeDays ? `${first} · ${timeRange(off.startAt, off.endAt, tz, lang)}` : first === last ? first : `${first} – ${last}`;
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-body tnum font-semibold">{when}</span>
        <span className="t-footnote truncate text-text-muted">{[t(`adm.off.${off.kind}`), off.note].filter(Boolean).join(" · ")}</span>
      </span>
      <button type="button" aria-label={t("adm.hr.remove")} disabled={open.isPending} className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-err-text disabled:opacity-40" onClick={() => open.mutate(off)}>
        <Trash2 size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

function OffForm({ masterId, tz, onClose, onBusy }: { masterId: string; tz: string; onClose: () => void; onBusy: (n: number) => void }) {
  const t = useT();
  const today = todayIn(tz);
  const block = useBlockTime({ silent: true });
  const [kind, setKind] = useState<"dayoff" | "vacation">("dayoff");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const bad = !!from && !!to && to < from;
  const submit = () =>
    block.mutate(
      { masterId, kind, startAt: dayRangeUtc(from, tz).from, endAt: dayRangeUtc(to, tz).to },
      {
        onSuccess: onClose,
        onError: (err) => {
          const n = busyCount(err);
          if (n === null) staffErrorToast(err);
          else onBusy(n);
        },
      },
    );
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        value={kind}
        options={[
          { value: "dayoff", label: t("adm.off.dayoff") },
          { value: "vacation", label: t("adm.off.vacation") },
        ]}
        onChange={setKind}
      />
      <TextField
        label={t("adm.hr.from")}
        type="date"
        min={today}
        value={from}
        onChange={(e) => {
          setFrom(e.target.value);
          if (to < e.target.value) setTo(e.target.value);
        }}
      />
      <TextField label={t("adm.hr.to")} type="date" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} />
      {bad && <p className="t-footnote text-err-text">{t("adm.aw.bad")}</p>}
      <Button size="lg" block disabled={!from || !to || bad} loading={block.isPending} onClick={submit}>
        {t("adm.hr.close")}
      </Button>
    </div>
  );
}
