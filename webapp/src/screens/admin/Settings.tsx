// Settings (A-11, F-A12): a list of sections with their current values, each opens as its own screen
// (/admin/settings/:section). There is no «Зберегти»: a choice is saved by the tap, a text — when its field is left.
// Demo: the niche is here too, next to the style; changing it starts the sandbox over.
import { CalendarClock, CalendarX, Check, Languages, Palette, ShieldCheck, Shapes, Store, UsersRound, Wallet } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LANGS, PAYMENT_MODES, PREPAY_TYPES, TIMEZONES } from "../../../../shared/constants";
import type { AdminSettingsDto, SettingsPatch } from "../../../../shared/types";
import { usePatchMe } from "../../api/mutations";
import { useMe } from "../../api/queries";
import { useSaveSettings, useSettings } from "../../api/settings";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { InfoRow } from "../../components/InfoRow";
import { LinkRow } from "../../components/LinkRow";
import { ScreenError } from "../../components/QueryState";
import { NichePicker } from "../../components/RoleSwitcher";
import { Screen, StepHeader } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { TextArea, TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { Toggle } from "../../components/Toggle";
import { minutesToHm } from "../../../../src/core/time";
import { duration, price } from "../../lib/format";
import { back, forward } from "../../lib/nav";
import { parseGeo } from "../../lib/stats";
import { haptic } from "../../lib/telegram";
import { useT, type T, type TextKey } from "../../texts";
import { TZ_NAME } from "../../texts/formats";
import { useThemeId } from "../../theme/useTheme";
import { InviteBody } from "./InviteBody";
import { StylePicker } from "./StylePicker";

const SECTIONS = {
  niche: "demo.niche",
  style: "adm.set.style",
  salon: "adm.set.salon",
  booking: "adm.set.booking",
  cancel: "adm.set.cancel",
  pay: "adm.set.pay",
  guard: "adm.set.guard",
  lang: "adm.set.app_lang",
  admins: "adm.set.admins",
} as const satisfies Record<string, TextKey>;
type Section = keyof typeof SECTIONS;
const isSection = (v: string | undefined): v is Section => v !== undefined && Object.hasOwn(SECTIONS, v);

export function Settings({ section }: { section?: string }) {
  const t = useT();
  const settings = useSettings();
  const open = isSection(section) ? section : null;
  return (
    <Screen key={open ?? "list"} onBack={() => back(open ? "/admin/settings" : "/admin/more")}>
      <div className="flex flex-col gap-2.5 px-3 pb-10 pt-3">
        <StepHeader title={t(open ? SECTIONS[open] : "adm.set.title")} />
        {settings.error && !settings.data ? (
          <ScreenError error={settings.error} onRetry={() => settings.refetch()} />
        ) : !settings.data ? (
          <>
            <Skeleton className="h-52" />
            <Skeleton className="h-72" />
          </>
        ) : open ? (
          <SectionBody s={settings.data} open={open} />
        ) : (
          <SectionList s={settings.data} />
        )}
      </div>
    </Screen>
  );
}

const hoursText = (t: T, n: number) => duration(n * 60, t.lang);

function SectionList({ s }: { s: AdminSettingsDto }) {
  const t = useT();
  const me = useMe().data;
  const theme = useThemeId();
  const r = s.rules;
  const go = (id: Section) => () => forward(`/admin/settings/${id}`);
  return (
    <>
      <Card className={LIST}>
        {me && me.mode !== "production" && <LinkRow icon={Shapes} label={t("demo.niche")} note={t(`demo.niche.${me.salon.preset}`)} onClick={go("niche")} />}
        <LinkRow icon={Palette} label={t("adm.set.style")} note={t(`theme.${theme}`)} onClick={go("style")} />
        <LinkRow icon={Store} label={t("adm.set.salon")} note={[s.salon.name, t.lang === "en" ? s.salon.addressEn || s.salon.address : s.salon.address].filter(Boolean).join(", ")} onClick={go("salon")} />
      </Card>
      <Card className={LIST}>
        <LinkRow icon={CalendarClock} label={t("adm.set.booking")} note={t("adm.set.v.booking", { step: duration(r.slotStepMin, t.lang), days: t.plural("adm.set.days", r.horizonDays) })} onClick={go("booking")} />
        <LinkRow icon={CalendarX} label={t("adm.set.cancel")} note={r.cancelDeadlineH === 0 ? t("adm.set.v.cancel_any") : t("adm.set.v.cancel", { h: hoursText(t, r.cancelDeadlineH) })} onClick={go("cancel")} />
        <LinkRow icon={Wallet} label={t("adm.set.pay")} note={t(`adm.pay.${r.payment.mode}`)} onClick={go("pay")} />
        <LinkRow icon={ShieldCheck} label={t("adm.set.guard")} note={t.plural("adm.set.v.guard", r.prepayThreshold)} onClick={go("guard")} />
      </Card>
      <Card className={LIST}>
        <LinkRow icon={Languages} label={t("adm.set.app_lang")} note={t(`lang.${t.lang}`)} onClick={go("lang")} />
        <LinkRow icon={UsersRound} label={t("adm.set.admins")} note={t.plural("adm.set.v.admins", s.admins.length)} onClick={go("admins")} />
      </Card>
    </>
  );
}

const LIST = "divide-y divide-border px-4";
const BLOCK = "flex flex-col gap-4 p-4";
const HINT = "t-footnote px-2 text-text-muted";

type Salon = NonNullable<SettingsPatch["salon"]>;
type Rules = NonNullable<SettingsPatch["rules"]>;

function SectionBody({ s, open }: { s: AdminSettingsDto; open: Section }) {
  const t = useT();
  const lang = t.lang;
  const save = useSaveSettings();
  const patchMe = usePatchMe();
  const demo = useMe().data?.mode !== "production";
  const [inviting, setInviting] = useState(false);
  const salon = (patch: Salon) => save.mutate({ salon: patch });
  const rules = (patch: Rules) => save.mutate({ rules: patch });
  const min = (n: number) => duration(n, lang);
  const hours = (n: number) => (n === 0 ? t("adm.set.until_start") : hoursText(t, n));

  switch (open) {
    case "niche":
      return <NichePicker />;
    case "style":
      return (
        <Card className="p-4">
          <StylePicker salonName={s.salon.name} onPick={(theme) => save.mutate({ theme })} />
        </Card>
      );
    case "lang":
      return (
        <>
          <Segmented value={lang} options={LANGS.map((l) => ({ value: l, label: t(`lang.${l}`) }))} onChange={(l) => patchMe.mutate({ lang: l })} />
          <p className={HINT}>{t("adm.set.app_lang_hint")}</p>
        </>
      );
    case "salon":
      return (
        <Card className={BLOCK}>
          {!demo && <p className="t-footnote text-text-muted">{t("adm.set.cover_hint")}</p>}
          <SavedText label={t("adm.set.name")} value={s.salon.name} max={60} required onSave={(name) => salon({ name })} />
          <SavedText area label={t("adm.set.about_uk")} value={s.salon.descriptionUk} max={500} onSave={(descriptionUk) => salon({ descriptionUk })} />
          <SavedText area label={t("adm.set.about_en")} value={s.salon.descriptionEn} max={500} onSave={(descriptionEn) => salon({ descriptionEn })} />
          <SavedText label={t("adm.set.address")} value={s.salon.address} max={160} onSave={(address) => salon({ address })} />
          <SavedText label={t("adm.set.address_en")} value={s.salon.addressEn} max={160} onSave={(addressEn) => salon({ addressEn })} />
          <SavedText
            label={t("adm.set.geo")}
            hint={t("adm.set.geo_hint")}
            value={s.salon.geo ? `${s.salon.geo.lat}, ${s.salon.geo.lng}` : ""}
            max={60}
            check={(v) => (parseGeo(v) === undefined ? t("adm.set.bad_geo") : null)}
            onSave={(v) => salon({ geo: parseGeo(v) ?? null })}
          />
          <SavedText label={t("adm.set.phone")} type="tel" value={s.salon.phone} max={24} onSave={(phone) => salon({ phone })} />
          <SavedText label={t("adm.set.instagram")} value={s.salon.instagram} max={120} onSave={(instagram) => salon({ instagram })} />
          <Choice label={t("adm.set.tz")} value={s.salon.timezone} options={[...TIMEZONES]} show={(z) => TZ_NAME[z]?.[lang] ?? z} onPick={(z) => salon({ timezone: z as Salon["timezone"] })} />
          {/* The shared demo spreadsheet is always in Ukrainian, so there the choice would do nothing. */}
          {!demo && (
            <Field label={t("adm.set.lang")}>
              <Segmented value={s.salon.defaultLang} options={LANGS.map((l) => ({ value: l, label: t(`lang.${l}`) }))} onChange={(defaultLang) => salon({ defaultLang })} />
            </Field>
          )}
        </Card>
      );
    case "booking":
      return (
        <>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.step")} value={s.rules.slotStepMin} options={[15, 30, 60]} show={min} onPick={(n) => rules({ slotStepMin: n as 15 | 30 | 60 })} />
            <p className="t-footnote -mt-2 text-text-muted">{t("adm.set.step_hint", { times: [0, 1, 2].map((i) => minutesToHm(600 + i * s.rules.slotStepMin)).join(", ") })}</p>
          </Card>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.buffer")} value={s.rules.bufferMin} options={[0, 5, 10, 15, 20, 30]} show={min} onPick={(bufferMin) => rules({ bufferMin })} />
          </Card>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.horizon")} value={s.rules.horizonDays} options={[7, 14, 30, 60, 90]} show={(n) => t.plural("adm.set.days", n)} onPick={(horizonDays) => rules({ horizonDays })} />
          </Card>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.lead")} value={s.rules.minLeadMin} options={[0, 30, 60, 120, 180, 720, 1440]} show={min} onPick={(minLeadMin) => rules({ minLeadMin })} />
          </Card>
          <Card className="px-4 py-2">
            <Toggle label={t("adm.set.manual")} on={s.rules.manualApproval} onChange={(manualApproval) => rules({ manualApproval })} />
          </Card>
        </>
      );
    case "cancel":
      return (
        <>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.deadline")} value={s.rules.cancelDeadlineH} options={[0, 1, 2, 3, 6, 12, 24, 48]} show={hours} onPick={(cancelDeadlineH) => rules({ cancelDeadlineH })} />
          </Card>
          <p className={HINT}>{t("adm.set.deadline_hint")}</p>
        </>
      );
    case "pay": {
      const pay = s.rules.payment;
      const set = (patch: Partial<typeof pay>) => rules({ payment: { ...pay, ...patch } });
      return (
        <>
          <h2 className={`${HINT} font-semibold`}>{t("adm.set.pay_mode")}</h2>
          <Card role="radiogroup" aria-label={t("adm.set.pay_mode")} className={LIST}>
            {PAYMENT_MODES.map((m) => (
              <RadioRow key={m} label={t(`adm.pay.${m}`)} note={t(`adm.set.pay.${m}.hint`)} on={m === pay.mode} onPick={() => set({ mode: m })} />
            ))}
          </Card>
          {pay.mode !== "full" && (
            <Card className={BLOCK}>
              <Field label={t("adm.set.pay_type")}>
                <Segmented
                  value={pay.prepayType}
                  options={PREPAY_TYPES.map((x) => ({ value: x, label: t(`adm.set.pay_type.${x}`) }))}
                  // 30 % or 200 грн to start with: the old number means nothing in the other unit.
                  onChange={(prepayType) => set({ prepayType, prepayValue: prepayType === "percent" ? 30 : 20_000 })}
                />
              </Field>
              <Choice
                label={t("adm.set.pay_value")}
                value={pay.prepayValue}
                options={pay.prepayType === "percent" ? [10, 20, 30, 50] : [10_000, 20_000, 30_000, 50_000]}
                show={(n) => (pay.prepayType === "percent" ? `${n}%` : price(n, lang))}
                onPick={(prepayValue) => set({ prepayValue })}
              />
            </Card>
          )}
          <p className={HINT}>{t(pay.mode === "onsite" ? "adm.set.pay_hint_onsite" : "adm.set.pay_hint")}</p>
        </>
      );
    }
    case "guard":
      return (
        <>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.threshold")} value={s.rules.prepayThreshold} options={[1, 2, 3, 5]} show={String} onPick={(prepayThreshold) => rules({ prepayThreshold })} />
          </Card>
          <Card className={BLOCK}>
            <Choice label={t("adm.set.max_active")} value={s.rules.maxActive} options={[1, 2, 3, 5, 10]} show={String} onPick={(maxActive) => rules({ maxActive })} />
          </Card>
        </>
      );
    case "admins":
      return (
        <>
          {s.admins.length > 0 && (
            <Card className={LIST}>
              {s.admins.map((a) => (
                <p key={a.tgId} className="flex min-h-14 items-center justify-between gap-3">
                  <span className="t-headline min-w-0 truncate">{a.name}</span>
                  {a.username && <span className="t-footnote shrink-0 text-text-muted">@{a.username}</span>}
                </p>
              ))}
            </Card>
          )}
          <Button size="lg" variant="soft" block onClick={() => setInviting(true)}>
            {t("adm.more.invite_admin")}
          </Button>
          <BottomSheet open={inviting} onClose={() => setInviting(false)} title={t("adm.more.invite_admin")}>
            <InviteBody role="admin" masters={[]} />
          </BottomSheet>
        </>
      );
  }
}

/** One of several, with a word about what it means. */
function RadioRow({ label, note, on, onPick }: { label: string; note: string; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={() => {
        if (on) return;
        haptic.select();
        onPick();
      }}
      className="pressable block min-h-[66px] w-full py-2.5"
    >
      <InfoRow
        left={
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${on ? "bg-accent text-on-accent" : "border-[1.5px] border-text-muted"}`}>
            {on && <Check size={17} strokeWidth={2.8} aria-hidden="true" />}
          </span>
        }
        value={label}
        note={note}
      />
    </button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="t-footnote font-semibold text-text-muted">{label}</span>
      {children}
    </div>
  );
}

/** Chips; a value set elsewhere (not among the options) is shown as one more chip. */
function Choice<V extends string | number>({ label, value, options, show, onPick }: { label: string; value: V; options: V[]; show: (v: V) => string; onPick: (v: V) => void }) {
  const all = options.includes(value) ? options : [...options, value].sort((a, b) => Number(a) - Number(b));
  return (
    <Field label={label}>
      <div className="flex flex-wrap gap-2">
        {all.map((o) => (
          <SlotChip
            key={o}
            wide
            label={show(o)}
            selected={o === value}
            onClick={() => {
              if (o === value) return;
              haptic.select();
              onPick(o);
            }}
          />
        ))}
      </div>
    </Field>
  );
}

interface SavedTextProps {
  label: string;
  value: string;
  max: number;
  onSave: (v: string) => void;
  required?: boolean;
  area?: boolean;
  type?: "text" | "tel";
  hint?: string;
  /** An error text for a value that can't be saved. */
  check?: (v: string) => string | null;
}

/** Saves when the field is left — or the screen is (Telegram's «back» takes no focus away first). */
function SavedText({ label, value, max, onSave, required, area, type = "text", hint, check }: SavedTextProps) {
  const [text, setText] = useState(value);
  const saved = useRef(value);
  // The server may tidy the value up (phone, Instagram) or refuse it.
  useEffect(() => {
    saved.current = value;
    setText(value);
  }, [value]);

  const commit = () => {
    const v = text.trim();
    if (v === saved.current) return;
    const error = check?.(v);
    if (error) return toast("error", error);
    if (required && !v) return setText(saved.current);
    saved.current = v;
    onSave(v);
  };
  const last = useRef(commit);
  last.current = commit;
  useEffect(() => () => last.current(), []);

  const props = { value: text, maxLength: max, onBlur: commit };
  return (
    <div className="flex flex-col gap-1.5">
      {area ? (
        <label className="flex flex-col gap-1.5">
          <span className="t-footnote font-semibold text-text-muted">{label}</span>
          <TextArea {...props} rows={5} onChange={(e) => setText(e.target.value)} />
        </label>
      ) : (
        <TextField label={label} type={type} autoComplete="off" {...props} onChange={(e) => setText(e.target.value)} />
      )}
      {hint && <span className="t-footnote text-text-muted">{hint}</span>}
    </div>
  );
}
