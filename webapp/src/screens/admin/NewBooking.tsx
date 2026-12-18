// S-ADM-NEW (F-A3): client → services → master → time on one screen. What is chosen becomes a card with a pencil.
// Opened from a free window the master and time are already filled in. Client limits do not apply to the admin; the server checks hours and overlaps again.
import { Search, UserPlus, UserRound } from "lucide-react";
import { useMemo, useState } from "react";
import type { AdminClientDto } from "../../../../shared/types";
import { MAX_SERVICES_PER_VISIT } from "../../../../shared/constants";
import { staffErrorToast, useAdminCreate, useAdminCreateVisit, useAdminWeek, useClientSearch } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { iconFor } from "../../components/icons";
import { InfoRow, RoundButton } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { ServiceRow } from "../../components/ServiceRow";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { SearchField, TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { dateShort, duration, price, time, timeRange, todayIn } from "../../lib/format";
import { scrollBehavior } from "../../lib/motion";
import { back } from "../../lib/nav";
import { isPhone, missingStep, type BookingStep, type VisitPart } from "../../lib/newBooking";
import { timeIssue, weekStart } from "../../lib/schedule";
import { haptic } from "../../lib/telegram";
import { useDebounced } from "../../lib/useDebounced";
import { needsSplit, visitWhen } from "../../lib/visit";
import { useT } from "../../texts";
import { TimePicker } from "./TimePicker";
import { VisitTimes } from "./VisitTimes";

interface Preset {
  /** Where «Назад» and a created booking lead: «Сьогодні» by default. */
  from?: string;
  date?: string;
  masterId?: string;
  startAt?: number;
}
let preset: Preset = {};
/** Set right before opening /admin/new. */
export function presetNewBooking(p: Preset): void {
  preset = p;
}

/** The phone keypad has no «done» key and would cover the rest of the form. */
const hideKeyboard = () => document.activeElement instanceof HTMLElement && document.activeElement.blur();

const SECTION = "t-headline px-2 pt-1.5";
/** Scrolled to by the main button: stays clear of Telegram's header. */
const BLOCK = "flex scroll-mt-[calc(16px+var(--safe-top))] flex-col gap-2.5";

export function NewBooking() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const create = useAdminCreate();
  const createVisit = useAdminCreateVisit();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";

  const [client, setClient] = useState<AdminClientDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [services, setServices] = useState<string[]>([]);
  const [open, setOpen] = useState<"services" | "master" | null>(null);
  const [home] = useState(preset.from ?? "/admin");
  const [masterId, setMasterId] = useState<string | null>(preset.masterId ?? null);
  const [date, setDate] = useState(() => (preset.date && preset.date > todayIn(tz) ? preset.date : todayIn(tz)));
  const [startAt, setStartAt] = useState<number | null>(preset.startAt ?? null);

  // No one master does all the services: a part for each (decision 124).
  const [parts, setParts] = useState<VisitPart[] | null>(null);

  const search = useDebounced(q.trim());
  const results = useClientSearch(search, !client && !adding);
  // Demo: a made-up client can't be booked, they are not in the database.
  const found = { data: results.data?.filter((c) => !c.synthetic) };
  const week = useAdminWeek(weekStart(date));

  const s = salon.data;
  const chosen = services.flatMap((id) => s?.services.find((x) => x.id === id) ?? []);
  const durationMin = chosen.reduce((n, x) => n + x.durationMin, 0);
  const total = chosen.reduce((n, x) => n + x.priceMinor, 0);
  const masters = (week.data?.masters ?? []).filter((m) => m.visible);
  const able = masters.filter((m) => services.every((id) => m.serviceIds.includes(id)));
  // Only one pro does all of it: nothing to choose.
  const master = able.find((m) => m.id === masterId) ?? (services.length > 0 && able.length === 1 ? (able[0] ?? null) : null);

  const split = !!s && able.length === 0 && needsSplit(s, services);

  const issue = week.data && master && startAt !== null && durationMin > 0 ? timeIssue(week.data, { masterId: master.id, date, tz, durationMin }, startAt) : null;
  const issueText = !issue || !master
    ? null
    : issue.code === "OUT_OF_HOURS"
      ? t("e.out_of_hours", { master: master.name })
      : t("e.overlap", { client: issue.booking.clientName, time_range: timeRange(issue.booking.startAt, issue.booking.endAt, tz, lang) });

  const phoneOk = isPhone(phone);
  const who = client ? { id: client.id } : adding && name.trim() && phoneOk ? { name: name.trim(), phone: phone.trim() } : null;
  const missing = missingStep({ hasClient: client !== null, adding, name, phone, services: chosen.length, hasMaster: split || master !== null, timeOk: split ? parts !== null : startAt !== null && !issue });
  const begins = split ? (parts?.[0]?.startAt ?? null) : startAt;
  const showStep = (step: BookingStep) => {
    const id = step === "name" || step === "phone" ? "client" : step;
    haptic.warning();
    hideKeyboard();
    document.getElementById(`new-${id}`)?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  };

  // One key per set of choices: a repeated tap is the same booking, changed choices are a new one (E7).
  const choices = JSON.stringify([who, services, split ? parts : [masterId, startAt]]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const idempotencyKey = useMemo(() => crypto.randomUUID(), [choices]);

  const submit = () => {
    if (!who || missing) return;
    const onSuccess = () => {
      toast("success", t("t.adm.created"));
      back(home);
    };
    if (split) {
      if (!parts) return;
      return createVisit.mutate(
        { client: who, parts: parts.map((p) => ({ services: p.services, master: p.master, startAt: p.startAt })), idempotencyKey },
        { onSuccess, onError: (err) => staffErrorToast(err, { tz }) },
      );
    }
    if (!master || startAt === null) return;
    create.mutate({ client: who, services, master: master.id, startAt, idempotencyKey }, { onSuccess, onError: (err) => staffErrorToast(err, { tz, master: master.name }) });
  };

  const toggle = (id: string) => {
    setParts(null);
    if (services.includes(id)) {
      setOpen("services");
      return setServices(services.filter((x) => x !== id));
    }
    if (services.length >= MAX_SERVICES_PER_VISIT) return toast("info", t("t.limit3"));
    haptic.select();
    hideKeyboard();
    // The first one is usually the only one: the list folds into a card, the pencil opens it again.
    setOpen(services.length === 0 ? null : "services");
    setServices([...services, id]);
  };

  const error = salon.error ?? week.error;
  const cat = category ?? s?.categories[0]?.id;
  return (
    <Screen onBack={() => back(home)}>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <StepHeader title={t("adm.new")} />
        {error && (!s || !week.data) ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !s || !week.data ? (
          <>
            <Skeleton className="h-20" />
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </>
        ) : (
          <>
            <section id="new-client" className={BLOCK}>
              {client ? (
                <Card className="p-4">
                  <InfoRow
                    left={<IconTile icon={UserRound} size={56} />}
                    label={t("adm.new.client")}
                    value={client.name}
                    note={client.phone ?? (client.username ? `@${client.username}` : undefined)}
                    right={<RoundButton label={t("adm.new.change")} onClick={() => setClient(null)} />}
                  />
                </Card>
              ) : adding ? (
                <Card className="flex flex-col gap-3 p-4">
                  <h2 className="t-headline">{t("adm.new.add")}</h2>
                  <TextField label={t("adm.new.name")} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
                  <TextField label={t("adm.new.phone")} type="tel" inputMode="tel" autoComplete="off" value={phone} maxLength={24} onChange={(e) => setPhone(e.target.value)} />
                  {phone.length >= 10 && !phoneOk && <p className="t-footnote text-err-text">{t("adm.new.bad_phone")}</p>}
                  <Button variant="ghost" icon={<Search size={18} aria-hidden="true" />} onClick={() => setAdding(false)}>
                    {t("adm.new.find")}
                  </Button>
                </Card>
              ) : (
                <>
                  <h2 className={SECTION}>{t("adm.new.client")}</h2>
                  <SearchField label={t("adm.new.search")} value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
                  <Button
                    size="lg"
                    variant="soft"
                    icon={<UserPlus size={18} aria-hidden="true" />}
                    onClick={() => {
                      // What was typed in the search goes on into the form.
                      if (/\d{3}/.test(q)) setPhone(q);
                      else setName(q);
                      setAdding(true);
                    }}
                  >
                    {t("adm.new.add")}
                  </Button>
                  {found.data && found.data.length > 0 && (
                    <Card className="divide-y divide-border px-4">
                      {found.data.slice(0, 5).map((c) => (
                        <button key={c.id} type="button" onClick={() => setClient(c)} className="flex min-h-[58px] w-full items-center py-2 text-left">
                          <ClientLines c={c} />
                        </button>
                      ))}
                    </Card>
                  )}
                  {search && found.data?.length === 0 && <p className="t-callout px-2 text-text-muted">{t("adm.new.none")}</p>}
                </>
              )}
            </section>

            <section id="new-services" className={BLOCK}>
              {chosen.length > 0 && open !== "services" ? (
                <Card className="p-4">
                  <InfoRow
                    left={<IconTile icon={iconFor(chosen[0]!.icon)} size={56} />}
                    label={t(chosen.length > 1 ? "adm.b.services" : "adm.new.service")}
                    value={chosen.map((x) => x.name[lang]).join(", ")}
                    note={<span className="tnum">{`${duration(durationMin, lang)} · ${price(total, lang)}`}</span>}
                    right={<RoundButton label={t("adm.new.change")} onClick={() => setOpen("services")} />}
                  />
                </Card>
              ) : (
                <>
                  <h2 className={SECTION}>{t("adm.b.services")}</h2>
                  <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3">
                    {s.categories.map((c) => (
                      <span key={c.id} className="shrink-0">
                        <SlotChip wide label={c.name[lang]} selected={c.id === cat} onClick={() => setCategory(c.id)} />
                      </span>
                    ))}
                  </div>
                  <Card className="px-4 [&>:first-child]:border-t-0">
                    {s.services
                      .filter((x) => x.categoryId === cat || services.includes(x.id))
                      .map((x) => (
                        <ServiceRow
                          key={x.id}
                          name={x.name[lang]}
                          duration={duration(x.durationMin, lang)}
                          price={price(x.priceMinor, lang)}
                          selected={services.includes(x.id)}
                          dimmed={services.length >= MAX_SERVICES_PER_VISIT}
                          onToggle={() => toggle(x.id)}
                        />
                      ))}
                  </Card>
                  {chosen.length > 0 && (
                    <Button size="lg" variant="soft" block onClick={() => setOpen(null)}>
                      {t("adm.new.done")}
                    </Button>
                  )}
                </>
              )}
            </section>

            {split && (
              <section id="new-time" className={BLOCK}>
                <VisitTimes key={services.join()} salon={s} masters={masters} services={services} date={date} preset={{ masterId, startAt }} week={week.data} onChange={setParts} />
              </section>
            )}

            {chosen.length > 0 && !split && (
              <section id="new-master" className={BLOCK}>
                {master && open !== "master" ? (
                  <Card className="p-4">
                    <InfoRow
                      left={<Avatar name={master.name} photo={master.photo} size={56} index={masters.indexOf(master)} />}
                      label={t("adm.b.master")}
                      value={master.name}
                      note={master.title[lang]}
                      right={able.length > 1 && <RoundButton label={t("adm.new.change")} onClick={() => setOpen("master")} />}
                    />
                  </Card>
                ) : (
                  <>
                    <h2 className={SECTION}>{t("adm.b.master")}</h2>
                    {able.length === 0 ? (
                      <p className="t-callout px-2 text-text-muted">{t("s.master.empty")}</p>
                    ) : (
                      <Card className="divide-y divide-border px-4">
                        {able.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              haptic.select();
                              setMasterId(m.id);
                              setOpen(null);
                            }}
                            className="pressable block min-h-[64px] w-full py-2"
                          >
                            <InfoRow left={<Avatar name={m.name} photo={m.photo} size={44} index={masters.indexOf(m)} />} value={m.name} note={m.title[lang]} />
                          </button>
                        ))}
                      </Card>
                    )}
                  </>
                )}
              </section>
            )}

            {master && durationMin > 0 && (
              <section id="new-time" className={BLOCK}>
                <Card className="p-4">
                <TimePicker
                  master={master}
                  tz={tz}
                  durationMin={durationMin}
                  date={date}
                  onDate={(d) => {
                    setDate(d);
                    setStartAt(null);
                  }}
                  value={startAt}
                  onPick={setStartAt}
                />
                </Card>
                {issueText && <p className="t-callout px-2 text-err-text">{issueText}</p>}
              </section>
            )}
          </>
        )}
      </div>
      <MainButton
        inPage
        text={missing || begins === null ? t(`adm.new.need.${missing ?? "time"}`) : t("adm.new.cta", { time: time(begins, tz, lang) })}
        disabled={!s || !week.data}
        progress={create.isPending || createVisit.isPending}
        onClick={() => (missing ? showStep(missing) : submit())}
        summary={
          chosen.length > 0 ? (
            <span className="t-callout flex justify-between gap-3 px-2">
              <span className="truncate text-text-muted">{split && parts ? visitWhen(parts, tz, lang) : [begins !== null ? dateShort(begins, tz, lang) : null, duration(durationMin, lang)].filter(Boolean).join(" · ")}</span>
              <span className="tnum shrink-0 font-semibold">{price(total, lang)}</span>
            </span>
          ) : undefined
        }
      />
    </Screen>
  );
}

function ClientLines({ c }: { c: AdminClientDto }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="t-body truncate font-semibold">{c.name}</span>
      {(c.phone || c.username) && <span className="t-footnote tnum truncate text-text-muted">{c.phone ?? `@${c.username}`}</span>}
    </span>
  );
}
