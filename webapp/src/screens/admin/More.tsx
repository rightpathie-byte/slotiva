// «Ще» (S-ADM-HOME): what does not fit the schedule. Services, pros (with their hours), block time,
// invites, settings, the Google Sheets export, the way back to the client app.
import { House, Lock, Settings2, Sheet, ShieldCheck, Sparkles, UserPlus, UsersRound } from "lucide-react";
import { useState } from "react";
import { useAdminWeek } from "../../api/admin";
import { useSalon } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Card } from "../../components/Card";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { TabBar } from "../../components/TabBar";
import { todayIn } from "../../lib/format";
import { back, forward, jump } from "../../lib/nav";
import { weekStart } from "../../lib/schedule";
import { useT } from "../../texts";
import { BlockTimeSheet, type BlockPreset } from "./BlockTimeSheet";
import { InviteBody } from "./InviteBody";
import { LinkRow } from "./MasterCard";

export function More() {
  const t = useT();
  const salon = useSalon();
  const tz = salon.data?.timezone ?? "Europe/Kyiv";
  const week = useAdminWeek(salon.data ? weekStart(todayIn(tz)) : null);
  const masters = week.data?.masters.filter((m) => m.visible) ?? [];
  const [blocking, setBlocking] = useState<BlockPreset | null>(null);
  const [inviting, setInviting] = useState<"master" | "admin" | null>(null);

  const error = salon.error ?? week.error;
  return (
    <Screen onBack={() => back("/admin")}>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <h1 className="t-display">{t("adm.tab.more")}</h1>
        {error && !week.data ? (
          <ScreenError error={error} onRetry={() => (salon.error ? salon.refetch() : week.refetch())} />
        ) : !week.data ? (
          <Skeleton className="h-56 w-full rounded-lg" />
        ) : (
          <Card className="divide-y divide-border px-4">
            <LinkRow icon={Sparkles} label={t("adm.svc.title")} onClick={() => forward("/admin/services")} />
            <LinkRow icon={UsersRound} label={t("adm.ms.title")} onClick={() => forward("/admin/masters")} />
            <LinkRow icon={Lock} label={t("adm.block.title")} onClick={() => setBlocking({})} />
            <LinkRow icon={UserPlus} label={t("adm.more.invite_master")} onClick={() => setInviting("master")} />
            <LinkRow icon={ShieldCheck} label={t("adm.more.invite_admin")} onClick={() => setInviting("admin")} />
            <LinkRow icon={Settings2} label={t("adm.set.title")} onClick={() => forward("/admin/settings")} />
            <LinkRow icon={Sheet} label={t("adm.sh.title")} onClick={() => forward("/admin/sheets")} />
            <LinkRow icon={House} label={t("adm.more.client")} onClick={() => jump("/")} />
          </Card>
        )}
      </div>
      <BlockTimeSheet preset={blocking} masters={masters} tz={tz} onClose={() => setBlocking(null)} />
      <BottomSheet open={inviting !== null} onClose={() => setInviting(null)} title={inviting === "admin" ? t("adm.more.invite_admin") : t("adm.more.invite_master")}>
        {inviting && <InviteBody key={inviting} role={inviting} masters={masters} />}
      </BottomSheet>
      <TabBar kind="admin" />
    </Screen>
  );
}
