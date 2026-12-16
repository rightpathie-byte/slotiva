// S-ADM-NEW (F-A3): client → services → master → time on one screen. Opened from a free window the master and time
// are already filled in. Client limits do not apply to the admin; the server checks hours and overlaps again.
import { Search, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import type { AdminClientDto } from "../../../../shared/types";
import { MAX_SERVICES_PER_VISIT } from "../../../../shared/types";
import { staffErrorToast, useAdminCreate, useAdminWeek, useClientSearch } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { MainButton } from "../../components/MainButton";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { ServiceRow } from "../../components/ServiceRow";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { dateShort, duration, price, time, timeRange, todayIn } from "../../lib/format";
import { back } from "../../lib/nav";
import { isPhone, missingStep, type BookingStep } from "../../lib/newBooking";
import { timeIssue, weekStart } from "../../lib/schedule";
import { haptic } from "../../lib/telegram";
import { useDebounced } from "../../lib/useDebounced";
import { useT } from "../../texts";
import { TimePicker } from "./TimePicker";

interface Preset {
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

const SECTION = "t-headline";
/** Scrolled to by the main button: stays clear of Telegram's header. */
const BLOCK = "flex scroll-mt-[calc(16px+var(--safe-top))] flex-col gap-3";

export function NewBooking() {
  const t = useT();
  const lang = t.lang;
  const salon = useSalon();
  const create = useAdminCreate();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";

  const [client, setClient] = useState<AdminClientDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [services, setServices] = useState<string[]>([]);
  const [masterId, setMasterId] = useState<string | null>(preset.masterId ?? null);
  const [date, setDate] = useState(() => (preset.date && preset.date > todayIn(tz) ? preset.date : todayIn(tz)));
  const [startAt, setStartAt] = useState<number | null>(preset.startAt ?? null);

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

  const issue = week.data && master && startAt !== null && durationMin > 0 ? timeIssue(week.data, { masterId: master.id, date, tz, durationMin }, startAt) : null;
  const issueText = !issue || !master
    ? null
    : issue.code === "OUT_OF_HOURS"
      ? t("e.out_of_hours", { master: master.name })
      : t("e.overlap", { client: issue.booking.clientName, time_range: timeRange(issue.booking.startAt, issue.booking.endAt, tz, lang) });

  const phoneOk = isPhone(phone);
  const who = client ? { id: client.id } : adding && name.trim() && phoneOk ? { name: name.trim(), phone: phone.trim() } : null;
  const missing = missingStep({ hasClient: client !== null, adding, name, phone, services: chosen.length, hasMaster: master !== null, timeOk: startAt !== null && !issue });
  const showStep = (step: BookingStep) => {
    const id = step === "name" || step === "phone" ? "client" : step;
    haptic.warning();
    hideKeyboard();
    document.getElementById(`new-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // One key per set of choices: a repeated tap is the same booking, changed choices are a new one (E7).
  const choices = JSON.stringify([who, services, masterId, startAt]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const idempotencyKey = useMemo(() => crypto.randomUUID(), [choices]);

  const submit = () => {
    if (!who || !master || startAt === null || missing) return;
    create.mutate(
      { client: who, services, master: master.id, startAt, idempotencyKey },
      {
        onSuccess: () => {
          toast("success", t("t.adm.created"));
          back("/admin");
        },
        onError: (err) => staffErrorToast(err, { tz, master: master.name }),
      },
    );
  };

  const toggle = (id: string) => {
    if (services.includes(id)) return setServices(services.filter((x) => x !== id));
    if (services.length >= MAX_SERVICES_PER_VISIT) return toast("info", t("t.limit3"));
    haptic.select();
    hideKeyboard();
    setServices([...services, id]);
  };

  const error = salon.error ?? week.error;
  const cat = category ?? s?.categories[0]?.id;
  return (
    <Screen onBack={() => back("/admin")}>
      <div className="flex flex-col gap-6 px-4 pb-6 pt-4">
        <h1 className="t-display">{t("adm.new")}</h1>
        {error && (!s || !week.data) ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !s || !week.data ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            <section id="new-client" className={BLOCK}>
              <h2 className={SECTION}>{t("adm.new.client")}</h2>
              {client ? (
                <Card className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <ClientLines c={client} />
                  <Button variant="ghost" className="px-2" onClick={() => setClient(null)}>
                    {t("adm.new.change")}
                  </Button>
                </Card>
              ) : adding ? (
                <>
                  <TextField label={t("adm.new.name")} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
                  <TextField label={t("adm.new.phone")} type="tel" inputMode="tel" autoComplete="off" value={phone} maxLength={24} onChange={(e) => setPhone(e.target.value)} />
                  {phone.length >= 10 && !phoneOk && <p className="t-footnote text-err-text">{t("adm.new.bad_phone")}</p>}
                  <Button variant="ghost" icon={<Search size={18} aria-hidden="true" />} onClick={() => setAdding(false)}>
                    {t("adm.new.find")}
                  </Button>
                </>
              ) : (
                <>
                  <TextField label={t("adm.new.search")} type="search" autoComplete="off" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
                  <Button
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
                        <button key={c.id} type="button" onClick={() => setClient(c)} className="flex w-full py-2.5 text-left">
                          <ClientLines c={c} />
                        </button>
                      ))}
                    </Card>
                  )}
                  {search && found.data?.length === 0 && <p className="t-callout text-text-muted">{t("adm.new.none")}</p>}
                </>
              )}
            </section>

            <section id="new-services" className={BLOCK}>
              <h2 className={SECTION}>{t("adm.b.services")}</h2>
              <div className="no-scrollbar -mx-4 -my-3 flex gap-2 overflow-x-auto px-4 py-3">
                {s.categories.map((c) => (
                  <span key={c.id} className="shrink-0">
                    <SlotChip wide label={c.name[lang]} selected={c.id === cat} onClick={() => setCategory(c.id)} />
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-2">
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
              </div>
            </section>

            {chosen.length > 0 && (
              <section id="new-master" className={BLOCK}>
                <h2 className={SECTION}>{t("adm.b.master")}</h2>
                {able.length === 0 ? (
                  <p className="t-callout text-text-muted">{t("s.master.empty")}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {able.map((m) => (
                      <SlotChip key={m.id} wide label={m.name} selected={m.id === master?.id} onClick={() => setMasterId(m.id)} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {master && durationMin > 0 && (
              <section id="new-time" className={BLOCK}>
                <h2 className={SECTION}>{t("adm.new.when")}</h2>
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
                {issueText && <p className="t-callout text-err-text">{issueText}</p>}
              </section>
            )}
          </>
        )}
      </div>
      <MainButton
        inPage
        text={missing || startAt === null ? t(`adm.new.need.${missing ?? "time"}`) : t("adm.new.cta", { time: time(startAt, tz, lang) })}
        disabled={!s || !week.data}
        progress={create.isPending}
        onClick={() => (missing ? showStep(missing) : submit())}
        summary={
          chosen.length > 0 ? (
            <span className="t-callout flex justify-between gap-3">
              <span className="truncate text-text-muted">{[startAt !== null ? dateShort(startAt, tz, lang) : null, duration(durationMin, lang)].filter(Boolean).join(" · ")}</span>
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
