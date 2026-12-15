// «Google Sheets» (A-10, F-A11): share the spreadsheet with the service account → paste its link → check and connect.
// Demo: all sandboxes write to one public spreadsheet without names, so there is nothing to connect.
import { CircleCheck, ExternalLink, Sheet } from "lucide-react";
import { useState } from "react";
import type { SheetsDto } from "../../../../shared/types";
import { ApiError } from "../../api/client";
import { useConnectSheet, useSheets } from "../../api/settings";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { Notice } from "../../components/Notice";
import { errorKey, ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TextField } from "../../components/TextField";
import { toast } from "../../components/Toast";
import { back } from "../../lib/nav";
import { haptic, openLink } from "../../lib/telegram";
import { useT } from "../../texts";

export function SheetsConnect() {
  const t = useT();
  const sheets = useSheets();
  return (
    <Screen onBack={() => back("/admin/more")}>
      <div className="flex flex-col gap-5 px-4 pb-10 pt-4">
        <h1 className="t-display">{t("adm.sh.title")}</h1>
        {sheets.error && !sheets.data ? (
          <ScreenError error={sheets.error} onRetry={() => sheets.refetch()} />
        ) : !sheets.data ? (
          <Skeleton className="h-56 w-full rounded-lg" />
        ) : (
          <Body s={sheets.data} />
        )}
      </div>
    </Screen>
  );
}

function Body({ s }: { s: SheetsDto }) {
  const t = useT();
  const [changing, setChanging] = useState(false);
  const { serviceEmail, url } = s;
  if (!serviceEmail || (s.shared && !url)) return <EmptyState icon={Sheet} text={t("adm.sh.off")} />;
  if (!url || changing) return <Connect email={serviceEmail} onDone={() => setChanging(false)} />;
  return (
    <>
      <Card className="flex items-start gap-3 p-4">
        <CircleCheck size={22} className="mt-px shrink-0 text-ok-text" aria-hidden="true" />
        <p className="t-body">{t(s.shared ? "adm.sh.demo" : "adm.sh.connected")}</p>
      </Card>
      {s.failing > 0 && <Notice text={t("adm.sh.failing")} />}
      <Button size="lg" block icon={<ExternalLink size={18} aria-hidden="true" />} onClick={() => openLink(url)}>
        {t("adm.sh.open")}
      </Button>
      {!s.shared && (
        <Button variant="ghost" block onClick={() => setChanging(true)}>
          {t("adm.sh.change")}
        </Button>
      )}
    </>
  );
}

function Connect({ email, onDone }: { email: string; onDone: () => void }) {
  const t = useT();
  const connect = useConnectSheet();
  const [link, setLink] = useState("");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      toast("success", t("t.copied"));
    } catch {
      /* no clipboard access: the address is on the screen and can be selected by hand */
    }
  };
  const err = connect.error;
  const code = err instanceof ApiError ? err.code : null;
  const message = !err ? null : code === "SHEETS_NO_ACCESS" ? t("adm.sh.no_access", { service_email: email }) : code === "VALIDATION" ? t("adm.sh.bad_link") : t(errorKey(err));

  return (
    <>
      <Card className="flex flex-col gap-3 p-4">
        <p className="t-body">{t("adm.sh.step1", { service_email: "" }).trim()}</p>
        <p className="t-footnote rounded-md bg-surface-soft p-3 text-soft-text select-all [overflow-wrap:anywhere]">{email}</p>
        <Button variant="soft" block onClick={copy}>
          {t("adm.sh.copy")}
        </Button>
      </Card>
      <Card className="flex flex-col gap-3 p-4">
        <TextField
          label={t("adm.sh.step2")}
          inputMode="url"
          autoComplete="off"
          value={link}
          maxLength={300}
          onChange={(e) => {
            setLink(e.target.value);
            connect.reset();
          }}
        />
        {message && <p className="t-footnote text-err-text [overflow-wrap:anywhere]">{message}</p>}
        <Button
          size="lg"
          block
          disabled={!link.trim()}
          loading={connect.isPending}
          onClick={() =>
            connect.mutate(link.trim(), {
              onSuccess: () => {
                haptic.success();
                onDone();
              },
            })
          }
        >
          {t("adm.sh.connect")}
        </Button>
      </Card>
    </>
  );
}
