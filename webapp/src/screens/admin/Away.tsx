// «Майстер не може працювати» (F-A8, E2): period and reason → S-ADM-AFFECTED, a decision for every booking → apply.
// Clients are told right away; the period becomes time off. If something changed meanwhile, the bookings that are
// left stay on the screen.
import { useEffect, useState } from "react";
import { UNAVAILABLE_REASONS } from "../../../../shared/constants";
import type { AffectedBookingDto, UnavailableReason } from "../../../../shared/types";
import { useAffected, useApplyAway, useCatalog, type Decision } from "../../api/catalog";
import { useSalon } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { MainButton } from "../../components/MainButton";
import { Notice } from "../../components/Notice";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { dateShort, timeRange, todayIn } from "../../lib/format";
import { back } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";
import { ContactLinks } from "./BookingSheet";

/** A master's id, or "cancel". */
type Choice = string;
const CANCEL: Choice = "cancel";

export function Away({ id }: { id: string }) {
  const t = useT();
  const salon = useSalon();
  const catalog = useCatalog();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const today = todayIn(tz);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState<UnavailableReason>("sick");
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [done, setDone] = useState(0);
  const apply = useApplyAway(id, setDone);

  const bad = !from || !to || to < from;
  const affected = useAffected(id, from, to, !bad && !apply.isPending);
  const list = affected.data ?? [];
  const nameOf = (m: string) => catalog.data?.masters.find((x) => x.id === m)?.name ?? "";
  const card = `/admin/masters/${encodeURIComponent(id)}`;

  // Fresh data: a master no longer free is not a valid choice any more.
  useEffect(() => {
    const rows = affected.data;
    if (!rows) return;
    setChoices((old) => Object.fromEntries(rows.flatMap((x) => (old[x.booking.id] === CANCEL || x.masters.includes(old[x.booking.id] ?? "") ? [[x.booking.id, old[x.booking.id] as string]] : []))));
  }, [affected.data]);

  const left = list.filter((x) => !choices[x.booking.id]).length;
  const pick = (bookingId: string, choice: Choice) => {
    haptic.select();
    setChoices({ ...choices, [bookingId]: choice });
  };
  const all = (choose: (x: AffectedBookingDto) => Choice) => {
    haptic.select();
    setChoices(Object.fromEntries(list.map((x) => [x.booking.id, choose(x)])));
  };

  const submit = () => {
    if (left > 0) return toast("info", t.plural("adm.aw.pick", left));
    const decisions = list.map(({ booking: b }): Decision => {
      const c = choices[b.id] as Choice;
      return c === CANCEL ? { bookingId: b.id, version: b.version, action: "cancel" } : { bookingId: b.id, version: b.version, action: "transfer", toMaster: c };
    });
    setDone(0);
    apply.mutate(
      { from, to, reason, decisions },
      {
        onSuccess: (failed) => {
          if (failed > 0) return toast("error", t("t.aw.partial"));
          toast("success", t(decisions.length > 0 ? "t.aw.done" : "t.aw.closed"));
          back(card);
        },
      },
    );
  };

  return (
    <Screen onBack={() => back(card)}>
      <div className="flex flex-col gap-2.5 px-3 pb-6 pt-3">
        <StepHeader label={nameOf(id)} title={t("adm.ms.away")} />
        <Card className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-2 gap-3">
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
        </div>
        {from && to && to < from && <p className="t-footnote text-err-text">{t("adm.aw.bad")}</p>}
        <div className="flex flex-col gap-1.5">
          <span className="t-footnote font-semibold text-text-muted">{t("adm.aw.reason")}</span>
          <div className="flex flex-wrap gap-2">
            {UNAVAILABLE_REASONS.map((r) => (
              <SlotChip key={r} wide label={t(`adm.aw.${r}`)} selected={r === reason} onClick={() => setReason(r)} />
            ))}
          </div>
        </div>
        </Card>

        {affected.error && !affected.data ? (
          <ScreenError error={affected.error} onRetry={() => affected.refetch()} />
        ) : !affected.data ? (
          !bad && <Skeleton className="h-48 w-full rounded-lg" />
        ) : list.length === 0 ? (
          <p className="t-body px-2 text-text-muted">{t("adm.aw.none")}</p>
        ) : (
          <section className="flex flex-col gap-2.5 pt-1.5">
            <h2 className="t-headline px-2">{t("adm.aw.affected", { n: list.length })}</h2>
            {list.length > 1 && (
              <div className="flex flex-col gap-2.5">
                {list.some((x) => x.masters.length > 0) && (
                  <Button size="lg" variant="soft" block onClick={() => all((x) => x.masters[0] ?? choices[x.booking.id] ?? "")}>
                    {t("adm.aw.all_transfer")}
                  </Button>
                )}
                <Button size="lg" variant="soft" block onClick={() => all(() => CANCEL)}>
                  {t("adm.aw.all_cancel")}
                </Button>
              </div>
            )}
            {list.map((x) => (
              <Affected key={x.booking.id} x={x} tz={tz} choice={choices[x.booking.id]} nameOf={nameOf} onPick={(c) => pick(x.booking.id, c)} />
            ))}
          </section>
        )}
      </div>
      {affected.data && !bad && (
        <MainButton
          inPage
          text={list.length > 0 ? t("adm.aw.cta") : t("adm.hr.close")}
          progress={apply.isPending}
          summary={
            apply.isPending && list.length > 1 ? (
              <p className="t-footnote tnum text-center text-text-muted">
                {done} / {list.length}
              </p>
            ) : left > 0 ? (
              <p className="t-footnote text-center text-text-muted">{t.plural("adm.aw.pick", left)}</p>
            ) : undefined
          }
          onClick={submit}
        />
      )}
    </Screen>
  );
}

function Affected({ x, tz, choice, nameOf, onPick }: { x: AffectedBookingDto; tz: string; choice: Choice | undefined; nameOf: (id: string) => string; onPick: (c: Choice) => void }) {
  const t = useT();
  const lang = t.lang;
  const b = x.booking;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-0.5">
        <span className="t-headline [overflow-wrap:anywhere]">{b.clientName}</span>
        <span className="t-footnote tnum text-text-muted">
          {dateShort(b.startAt, tz, lang)} · {timeRange(b.startAt, b.endAt, tz, lang)}
        </span>
        <span className="t-footnote text-text-muted">{b.items.map((i) => i.name[lang]).join(", ")}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {x.masters.map((m) => (
          <SlotChip key={m} wide label={t("adm.aw.transfer", { other_master: nameOf(m) })} selected={choice === m} onClick={() => onPick(m)} />
        ))}
        <SlotChip wide label={t("adm.aw.cancel")} selected={choice === CANCEL} onClick={() => onPick(CANCEL)} />
      </div>
      {x.masters.length === 0 && <p className="t-footnote text-text-muted">{t("adm.aw.nobody")}</p>}
      {!x.notified && (
        <>
          <Notice text={t("adm.aw.phone")} />
          <ContactLinks phone={b.clientPhone} username={null} />
        </>
      )}
    </Card>
  );
}
