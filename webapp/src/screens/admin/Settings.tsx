// Settings (A-11, F-A12). There is no «Зберегти»: a choice is saved by the tap, a text — when its field is left.
// Demo: the niche is here too, next to the style; changing it starts the sandbox over.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LANGS, PAYMENT_MODES, PREPAY_TYPES, TIMEZONES, type AdminSettingsDto, type SettingsPatch } from "../../../../shared/types";
import { usePatchMe } from "../../api/mutations";
import { useMe } from "../../api/queries";
import { useSaveSettings, useSettings } from "../../api/settings";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ScreenError } from "../../components/QueryState";
import { NichePicker } from "../../components/RoleSwitcher";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { TextArea, TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { Toggle } from "../../components/Toggle";
import { minutesToHm } from "../../../../src/core/time";
import { duration, price } from "../../lib/format";
import { back } from "../../lib/nav";
import { parseGeo } from "../../lib/stats";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";
import { TZ_NAME } from "../../texts/formats";
import { InviteBody } from "./InviteBody";
import { StylePicker } from "./StylePicker";

export function Settings() {
  const t = useT();
  const settings = useSettings();
  return (
    <Screen onBack={() => back("/admin/more")}>
      <div className="flex flex-col gap-7 px-4 pb-10 pt-4">
        <h1 className="t-display">{t("adm.set.title")}</h1>
        {settings.error && !settings.data ? (
          <ScreenError error={settings.error} onRetry={() => settings.refetch()} />
        ) : !settings.data ? (
          <>
            <Skeleton className="h-52 w-full rounded-lg" />
            <Skeleton className="h-72 w-full rounded-lg" />
          </>
        ) : (
          <Groups s={settings.data} />
        )}
      </div>
    </Screen>
  );
}

type Salon = NonNullable<SettingsPatch["salon"]>;
type Rules = NonNullable<SettingsPatch["rules"]>;

function Groups({ s }: { s: AdminSettingsDto }) {
  const t = useT();
  const lang = t.lang;
  const save = useSaveSettings();
  const patchMe = usePatchMe();
  const demo = useMe().data?.mode !== "production";
  const [inviting, setInviting] = useState(false);
  const salon = (patch: Salon) => save.mutate({ salon: patch });
  const rules = (patch: Rules) => save.mutate({ rules: patch });
  const min = (n: number) => duration(n, lang);
  const hours = (n: number) => (n === 0 ? t("adm.set.until_start") : duration(n * 60, lang));

  return (
    <>
      {demo && (
        <Group title={t("demo.niche")}>
          <NichePicker />
        </Group>
      )}

      <Group title={t("adm.set.style")}>
        <StylePicker salonName={s.salon.name} onPick={(theme) => save.mutate({ theme })} />
      </Group>

      <Group title={t("adm.set.app_lang")}>
        <Segmented value={lang} options={LANGS.map((l) => ({ value: l, label: t(`lang.${l}`) }))} onChange={(l) => patchMe.mutate({ lang: l })} />
        <p className="t-footnote text-text-muted">{t("adm.set.app_lang_hint")}</p>
      </Group>

      <Group title={t("adm.set.salon")}>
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
      </Group>

      <Group title={t("adm.set.booking")}>
        <Choice label={t("adm.set.step")} value={s.rules.slotStepMin} options={[15, 30, 60]} show={min} onPick={(n) => rules({ slotStepMin: n as 15 | 30 | 60 })} />
        <p className="t-footnote -mt-2 text-text-muted">{t("adm.set.step_hint", { times: [0, 1, 2].map((i) => minutesToHm(600 + i * s.rules.slotStepMin)).join(", ") })}</p>
        <Choice label={t("adm.set.buffer")} value={s.rules.bufferMin} options={[0, 5, 10, 15, 20, 30]} show={min} onPick={(bufferMin) => rules({ bufferMin })} />
        <Choice label={t("adm.set.horizon")} value={s.rules.horizonDays} options={[7, 14, 30, 60, 90]} show={(n) => t.plural("adm.set.days", n)} onPick={(horizonDays) => rules({ horizonDays })} />
        <Choice label={t("adm.set.lead")} value={s.rules.minLeadMin} options={[0, 30, 60, 120, 180, 720, 1440]} show={min} onPick={(minLeadMin) => rules({ minLeadMin })} />
        <Toggle label={t("adm.set.manual")} on={s.rules.manualApproval} onChange={(manualApproval) => rules({ manualApproval })} />
      </Group>

      <Group title={t("adm.set.cancel")}>
        <Choice label={t("adm.set.deadline")} value={s.rules.cancelDeadlineH} options={[0, 1, 2, 3, 6, 12, 24, 48]} show={hours} onPick={(cancelDeadlineH) => rules({ cancelDeadlineH })} />
        <p className="t-footnote text-text-muted">{t("adm.set.deadline_hint")}</p>
      </Group>

      <Group title={t("adm.set.pay")}>
        <Choice label={t("adm.set.pay_mode")} value={s.rules.payment.mode} options={[...PAYMENT_MODES]} show={(m) => t(`adm.pay.${m}`)} onPick={(mode) => rules({ payment: { ...s.rules.payment, mode } })} />
        {s.rules.payment.mode !== "full" && (
          <>
            <Field label={t("adm.set.pay_type")}>
              <Segmented
                value={s.rules.payment.prepayType}
                options={PREPAY_TYPES.map((x) => ({ value: x, label: t(`adm.set.pay_type.${x}`) }))}
                // 30 % or 200 грн to start with: the old number means nothing in the other unit.
                onChange={(prepayType) => rules({ payment: { ...s.rules.payment, prepayType, prepayValue: prepayType === "percent" ? 30 : 20_000 } })}
              />
            </Field>
            <Choice
              label={t("adm.set.pay_value")}
              value={s.rules.payment.prepayValue}
              options={s.rules.payment.prepayType === "percent" ? [10, 20, 30, 50] : [10_000, 20_000, 30_000, 50_000]}
              show={(n) => (s.rules.payment.prepayType === "percent" ? `${n}%` : price(n, lang))}
              onPick={(prepayValue) => rules({ payment: { ...s.rules.payment, prepayValue } })}
            />
          </>
        )}
        <p className="t-footnote text-text-muted">{t(s.rules.payment.mode === "onsite" ? "adm.set.pay_hint_onsite" : "adm.set.pay_hint")}</p>
      </Group>

      <Group title={t("adm.set.guard")}>
        <Choice label={t("adm.set.max_active")} value={s.rules.maxActive} options={[1, 2, 3, 5, 10]} show={String} onPick={(maxActive) => rules({ maxActive })} />
        <Choice label={t("adm.set.threshold")} value={s.rules.prepayThreshold} options={[1, 2, 3, 5]} show={String} onPick={(prepayThreshold) => rules({ prepayThreshold })} />
      </Group>

      <Group title={t("adm.set.admins")}>
        {s.admins.length > 0 && (
          <Card className="divide-y divide-border px-4">
            {s.admins.map((a) => (
              <p key={a.tgId} className="flex min-h-12 items-center justify-between gap-3">
                <span className="t-body min-w-0 truncate font-semibold">{a.name}</span>
                {a.username && <span className="t-footnote shrink-0 text-text-muted">@{a.username}</span>}
              </p>
            ))}
          </Card>
        )}
        <Button variant="soft" block onClick={() => setInviting(true)}>
          {t("adm.more.invite_admin")}
        </Button>
      </Group>
      <BottomSheet open={inviting} onClose={() => setInviting(false)} title={t("adm.more.invite_admin")}>
        <InviteBody role="admin" masters={[]} />
      </BottomSheet>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="t-title">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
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
