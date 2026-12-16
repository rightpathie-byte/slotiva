// «Ще» (S-ADM-HOME): what does not fit the schedule. Services, pros (with their hours), block time,
// invites, settings, the Google Sheets export, the way back to the client app. Grouped by what they are about.
import { House, Lock, RotateCcw, Settings2, Sheet, ShieldCheck, Sparkles, UserPlus, UsersRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAdminWeek } from "../../api/admin";
import { useCatalog } from "../../api/catalog";
import { useResetDemo } from "../../api/demo";
import { useMe, useSalon } from "../../api/queries";
import { useSheets } from "../../api/settings";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { LinkRow } from "../../components/LinkRow";
import { ScreenError } from "../../components/QueryState";
import { Screen, StepHeader } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { todayIn } from "../../lib/format";
import { forward, jump } from "../../lib/nav";
import { weekStart } from "../../lib/schedule";
import { useT } from "../../texts";
import { BlockTimeSheet, type BlockPreset } from "./BlockTimeSheet";
import { InviteBody } from "./InviteBody";

export function More() {
  const t = useT();
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const week = useAdminWeek(salon.data ? weekStart(todayIn(tz)) : null);
  const masters = week.data?.masters.filter((m) => m.visible) ?? [];
  // Only for the notes under the rows: the list does not wait for them.
  const catalog = useCatalog().data;
  const sheets = useSheets().data;
  const demo = useMe().data?.mode === "demo";
  const reset = useResetDemo();
  const [resetting, setResetting] = useState(false);
  const [blocking, setBlocking] = useState<BlockPreset | null>(null);
  const [inviting, setInviting] = useState<"master" | "admin" | null>(null);

  const error = salon.error ?? week.error;
  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pb-2 pt-3">
        <StepHeader title={t("adm.tab.more")} />
        {error && !week.data ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !week.data ? (
          <Skeleton className="h-96" />
        ) : (
          <>
            <Group title={t("adm.more.work")}>
              <LinkRow
                icon={Sparkles}
                label={t("adm.svc.title")}
                note={catalog && `${t.plural("adm.ms.services", catalog.services.length)} · ${t.plural("adm.more.cats", catalog.categories.length)}`}
                onClick={() => forward("/admin/services")}
              />
              <LinkRow icon={UsersRound} label={t("adm.ms.title")} note={catalog && t.plural("adm.more.masters", catalog.masters.length)} onClick={() => forward("/admin/masters")} />
              <LinkRow icon={Lock} label={t("adm.block.title")} note={t("adm.more.block.hint")} onClick={() => setBlocking({})} />
            </Group>
            <Group title={t("adm.more.team")}>
              <LinkRow icon={UserPlus} label={t("adm.more.invite_master")} note={t("adm.more.invite_master.hint")} onClick={() => setInviting("master")} />
              <LinkRow icon={ShieldCheck} label={t("adm.more.invite_admin")} note={t("adm.more.invite_admin.hint")} onClick={() => setInviting("admin")} />
            </Group>
            <Group title={t("adm.more.salon")}>
              <LinkRow icon={Settings2} label={t("adm.set.title")} note={t("adm.more.settings.hint")} onClick={() => forward("/admin/settings")} />
              <LinkRow icon={Sheet} label={t("adm.sh.title")} note={sheets && t(sheets.url ? "adm.more.sheets.on" : "adm.more.sheets.off")} onClick={() => forward("/admin/sheets")} />
            </Group>
            <Card className="mt-1.5 divide-y divide-border px-4">
              <LinkRow icon={House} label={t("adm.more.client")} note={t("adm.more.client.hint")} onClick={() => jump("/")} />
              {demo && <LinkRow icon={RotateCcw} label={t("demo.reset")} note={t("adm.more.reset.hint")} onClick={() => setResetting(true)} />}
            </Card>
          </>
        )}
      </div>
      <BlockTimeSheet preset={blocking} masters={masters} tz={tz} onClose={() => setBlocking(null)} />
      <BottomSheet open={inviting !== null} onClose={() => setInviting(null)} title={inviting === "admin" ? t("adm.more.invite_admin") : t("adm.more.invite_master")}>
        {inviting && <InviteBody key={inviting} role={inviting} masters={masters} />}
      </BottomSheet>
      <BottomSheet open={resetting} onClose={() => setResetting(false)}>
        <div className="flex flex-col gap-4">
          <p className="t-body px-2">{t("d.reset")}</p>
          <Button size="lg" variant="danger" block loading={reset.isPending} onClick={() => reset.mutate(undefined, { onSettled: () => setResetting(false) })}>
            {t("d.reset.yes")}
          </Button>
          <Button size="lg" variant="soft" block onClick={() => setResetting(false)}>
            {t("d.reset.no")}
          </Button>
        </div>
      </BottomSheet>
      <TabBar kind="admin" />
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 pt-1.5">
      <h2 className="t-footnote px-2 font-semibold text-text-muted">{title}</h2>
      <Card className="divide-y divide-border px-4">{children}</Card>
    </section>
  );
}
