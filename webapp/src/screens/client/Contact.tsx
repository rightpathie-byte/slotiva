// S-CONTACT (F-C2, only while /me has no phone): phone icon in a circle, title, why we ask, «Ім'я» field,
// MainButton «Поділитися контактом» → WebApp.requestContact(). The bot saves the phone from the contact message
// (src/bot/handlers/contact.ts); we wait for /me to show it, then go on to S-CONFIRM.
import { Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { get } from "../../api/client";
import { keys, queryClient, useMe } from "../../api/queries";
import type { MeDto } from "../../../../shared/types";
import { MainButton } from "../../components/MainButton";
import { Screen } from "../../components/Screen";
import { TextField } from "../../components/TextField";
import { updateDraft, useDraft } from "../../lib/draft";
import { back, forward } from "../../lib/nav";
import { haptic, requestContact } from "../../lib/telegram";
import { useT } from "../../texts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The contact message reaches the bot a moment later: ask /me up to ~8 s. */
async function waitForPhone(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await wait(1000);
    const me = await get<{ me: MeDto }>("/me").then((r) => r.me).catch(() => null);
    if (me?.hasPhone) {
      queryClient.setQueryData(keys.me, me);
      return;
    }
  }
}

export function Contact() {
  const t = useT();
  const me = useMe();
  const draft = useDraft();
  const [name, setName] = useState(draft.name ?? "");
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => updateDraft({ step: "/book/contact" }), []);
  // /me came after the first render: prefill the name once.
  useEffect(() => {
    if (!name && me.data) setName(me.data.clientName ?? me.data.firstName);
  }, [me.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async () => {
    const clean = name.trim();
    if (!clean || busy) return;
    updateDraft({ name: clean });
    setBusy(true);
    const ok = await requestContact();
    if (!ok) {
      haptic.error();
      setRefused(true);
      setBusy(false);
      return;
    }
    setRefused(false);
    await waitForPhone();
    setBusy(false);
    forward("/book/confirm");
  };

  return (
    <Screen onBack={() => back("/book/time")}>
      <div className="flex flex-col items-center gap-4 px-4 pb-6 pt-8 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-surface-soft text-accent">
          <Phone size={36} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h1 className="t-display">{t("s.contact.title")}</h1>
        <p className="t-callout max-w-[340px] text-text-muted">{t("s.contact.text")}</p>
        <div className="w-full text-left">
          <TextField label={t("s.contact.name")} value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </div>
        {refused && <p className="t-footnote rounded-md bg-err-bg px-4 py-3 text-left text-err-text">{t("s.contact.refused")}</p>}
      </div>
      <MainButton text={t("s.contact.cta")} disabled={!name.trim()} progress={busy} onClick={share} />
    </Screen>
  );
}
