// Profile (05-design §7): name and phone with a pencil (both can be corrected, decision 108), language (C-12: switches at
// once, no restart), staff get the way into «Адмінка» / «Мій розклад»; demo: «Подивитися як» and «Хочу такого бота» (D-05).
import { CalendarCheck, CircleAlert, Eye, Settings } from "lucide-react";
import { useState } from "react";
import type { Lang, MeDto } from "../../../../shared/types";
import { normalizePhone } from "../../../../src/core/phone";
import { usePatchMe } from "../../api/mutations";
import { useMe } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { DevLinks } from "../../components/DevLinks";
import { IconTile } from "../../components/IconTile";
import { Chevron, InfoRow, RoundButton } from "../../components/InfoRow";
import { ScreenError } from "../../components/QueryState";
import { DemoSheet } from "../../components/RoleSwitcher";
import { Screen, StepHeader } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { TextField } from "../../components/TextField";
import { forward } from "../../lib/nav";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";

export function Profile() {
  const t = useT();
  const me = useMe();
  const patchMe = usePatchMe();
  const [editing, setEditing] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const m = me.data;
  const name = m ? (m.clientName ?? m.firstName) : "";
  const link = (icon: typeof Eye, label: string, onClick: () => void, note?: string) => (
    <button type="button" onClick={onClick} className="block min-h-[60px] w-full py-2">
      <InfoRow left={<IconTile icon={icon} size={42} quiet />} value={label} note={note} right={<Chevron />} />
    </button>
  );

  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <StepHeader title={t("tab.profile")} />
        {me.error && !m ? (
          <ScreenError error={me.error} onRetry={() => me.refetch()} />
        ) : !m ? (
          <>
            <Skeleton className="h-[88px]" />
            <Skeleton className="h-24" />
          </>
        ) : (
          <>
            <Card className="flex items-center gap-3.5 p-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-tint text-[22px] font-bold text-tint-accent" aria-hidden="true">
                {name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[20px] font-bold leading-6 [overflow-wrap:anywhere]">{name}</span>
                <span className="t-body tnum text-text-muted">{m.phone ?? t("s.profile.no_phone")}</span>
              </span>
              <RoundButton label={t("s.confirm.edit")} onClick={() => setEditing(true)} />
            </Card>

            <Card className="flex flex-col gap-2 p-4">
              <h2 className="t-footnote text-text-muted">{t("s.profile.lang")}</h2>
              <Segmented<Lang>
                value={t.lang}
                onChange={(lang) => patchMe.mutate({ lang })}
                options={[
                  { value: "uk", label: t("lang.uk") },
                  { value: "en", label: t("lang.en") },
                ]}
              />
            </Card>

            {(m.roles.admin || m.roles.masterId || m.mode === "demo") && (
              <Card className="divide-y divide-border px-4 py-1.5">
                {m.mode === "demo" ? (
                  link(Eye, t("demo.title"), () => setDemoOpen(true), t("s.profile.demo.text"))
                ) : (
                  <>
                    {m.roles.admin && link(Settings, t("s.profile.admin"), () => forward("/admin"))}
                    {m.roles.masterId && link(CalendarCheck, t("s.profile.master"), () => forward("/master"))}
                  </>
                )}
              </Card>
            )}

            {m.mode === "demo" && (
              <section className="flex flex-col gap-2.5 rounded-lg bg-tint px-4 py-[18px]">
                <h2 className="text-[20px] font-bold leading-6">{t("s.profile.dev")}</h2>
                <p className="t-callout">{t("s.profile.dev.text")}</p>
                <DevLinks links={m.devLinks} />
              </section>
            )}
          </>
        )}
      </div>
      {m && <EditSheet me={m} open={editing} onClose={() => setEditing(false)} />}
      <DemoSheet open={demoOpen} onClose={() => setDemoOpen(false)} />
      <TabBar />
    </Screen>
  );
}

function EditSheet({ me, open, onClose }: { me: MeDto; open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <BottomSheet open={open} onClose={onClose} title={t("s.profile.edit")}>
      <EditForm me={me} onDone={onClose} />
    </BottomSheet>
  );
}

/** Mounted anew every time the sheet opens, so it always starts with the saved values. */
function EditForm({ me, onDone }: { me: MeDto; onDone: () => void }) {
  const t = useT();
  const patchMe = usePatchMe();
  const [name, setName] = useState(me.clientName ?? me.firstName);
  const [phone, setPhone] = useState(me.phone ?? "");
  const [bad, setBad] = useState(false);

  const save = () => {
    if (!name.trim() || patchMe.isPending) return;
    // An empty field means «not changed»: the salon must not lose the number.
    const clean = phone.trim() ? normalizePhone(phone) : null;
    if (phone.trim() && !clean) {
      haptic.error();
      setBad(true);
      return;
    }
    patchMe.mutate({ name: name.trim(), ...(clean && clean !== me.phone ? { phone: clean } : {}) }, { onSuccess: onDone });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <Card className="flex flex-col gap-3 p-4">
        <TextField label={t("s.contact.name")} value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        <TextField label={t("s.profile.phone")} type="tel" inputMode="tel" autoComplete="tel" placeholder="+380" maxLength={20} value={phone} aria-invalid={bad} onChange={(e) => (setPhone(e.target.value), setBad(false))} />
        {bad && (
          <p role="alert" className="shake t-callout flex items-center gap-1.5 font-semibold text-err-text">
            <CircleAlert size={18} className="shrink-0" aria-hidden="true" />
            {t("s.contact.bad")}
          </p>
        )}
      </Card>
      <Button size="lg" block disabled={!name.trim()} loading={patchMe.isPending} onClick={save}>
        {t("s.profile.save")}
      </Button>
    </div>
  );
}
