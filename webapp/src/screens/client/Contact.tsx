// S-CONTACT (F-C2, decision 108; only while /me has no phone). Two ways: Telegram shares the number itself
// (requestContact → the bot saves it, src/bot/handlers/contact.ts; we wait for /me to show it), or the client types one —
// by choice, or at once when Telegram could not give it. A typed number goes through PATCH /api/me.
import { CircleAlert, Pencil, Phone, Send, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import type { MeDto } from "../../../../shared/types";
import { normalizePhone } from "../../../../src/core/phone";
import { get } from "../../api/client";
import { usePatchMe } from "../../api/mutations";
import { keys, queryClient, useMe } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { InfoRow, RoundButton } from "../../components/InfoRow";
import { MainButton } from "../../components/MainButton";
import { Screen, StepHeader } from "../../components/Screen";
import { TextField } from "../../components/TextField";
import { updateDraft, useDraft } from "../../lib/draft";
import { back, forward } from "../../lib/nav";
import { haptic, requestContact } from "../../lib/telegram";
import { useT } from "../../texts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The contact message reaches the bot a moment later: ask /me up to ~8 s. False — it never came. */
async function waitForPhone(): Promise<boolean> {
  for (let i = 0; i < 8; i++) {
    await wait(1000);
    const me = await get<{ me: MeDto }>("/me").then((r) => r.me).catch(() => null);
    if (me?.hasPhone) {
      queryClient.setQueryData(keys.me, me);
      return true;
    }
  }
  return false;
}

export function Contact() {
  const t = useT();
  const me = useMe();
  const draft = useDraft();
  const patchMe = usePatchMe();
  const name = draft.name ?? me.data?.clientName ?? me.data?.firstName ?? "";
  const [editName, setEditName] = useState(false);
  const [typed, setTyped] = useState(false);
  const [phone, setPhone] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => updateDraft({ step: "/book/contact" }), []);

  const next = () => forward("/book/confirm");

  const share = async () => {
    if (!name.trim() || busy) return;
    updateDraft({ name: name.trim() });
    setBusy(true);
    const ok = (await requestContact()) && (await waitForPhone());
    setBusy(false);
    if (ok) return next();
    // Refused, not supported, or the number never came: no dead end, the number can be typed.
    haptic.warning();
    setTyped(true);
  };

  const save = () => {
    if (!name.trim() || patchMe.isPending) return;
    const clean = normalizePhone(phone);
    if (!clean) {
      haptic.error();
      setBad(true);
      return;
    }
    updateDraft({ name: name.trim() });
    patchMe.mutate({ phone: clean }, { onSuccess: next });
  };

  return (
    <Screen onBack={() => back("/book/time")}>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-1">
        <StepHeader title={t("s.contact.title")} />
        <p className="px-2 pb-1 text-[17px] leading-6">{t(typed ? "s.contact.text.typed" : "s.contact.text")}</p>

        <Card className="divide-y divide-border px-4">
          {editName ? (
            <div className="py-3.5">
              <TextField label={t("s.contact.name")} value={name} maxLength={60} autoFocus autoComplete="given-name" onChange={(e) => updateDraft({ name: e.target.value })} onBlur={() => name.trim() && setEditName(false)} />
            </div>
          ) : (
            <InfoRow className="min-h-[76px] py-2.5" left={<IconTile icon={UserRound} />} label={t("s.contact.name")} value={name} right={<RoundButton label={t("s.confirm.edit")} onClick={() => setEditName(true)} />} />
          )}
          {typed ? (
            <div className="flex flex-col gap-2 py-3.5">
              <TextField
                label={t("s.profile.phone")}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoFocus
                placeholder="+380"
                value={phone}
                maxLength={20}
                aria-invalid={bad}
                onChange={(e) => (setPhone(e.target.value), setBad(false))}
              />
              {bad && (
                <p role="alert" className="shake t-callout flex items-center gap-1.5 font-semibold text-err-text">
                  <CircleAlert size={18} className="shrink-0" aria-hidden="true" />
                  {t("s.contact.bad")}
                </p>
              )}
            </div>
          ) : (
            <InfoRow className="min-h-[76px] py-2.5" left={<IconTile icon={Phone} />} label={t("s.profile.phone")} value={t("s.contact.from_tg")} />
          )}
        </Card>

        <Button size="lg" variant="soft" block disabled={busy} className="!text-accent" icon={typed ? <Send size={19} aria-hidden="true" /> : <Pencil size={19} aria-hidden="true" />} onClick={() => (setTyped(!typed), setBad(false))}>
          {t(typed ? "s.contact.use_tg" : "s.contact.other")}
        </Button>
        <p className="t-footnote px-2 pt-0.5 text-text-muted">{t("s.contact.note")}</p>
      </div>
      {/* A keyboard on the screen → our own button (decision 57). */}
      <MainButton inPage={typed || editName} text={t(typed ? "s.services.next" : "s.contact.cta")} disabled={!name.trim() || (typed && !phone.trim())} progress={busy || patchMe.isPending} onClick={typed ? save : share} />
    </Screen>
  );
}
