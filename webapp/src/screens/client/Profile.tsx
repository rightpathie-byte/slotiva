// Profile (05-design §7): name and phone, language (C-12: switches at once, no restart), demo: «Хочу такого бота»
// as a separate accent card with the developer's links (D-05); staff get the way into «Адмінка» / «Мій розклад».
import { CalendarCheck, MessageCircle, Settings, Sparkles } from "lucide-react";
import { usePatchMe } from "../../api/mutations";
import { useMe } from "../../api/queries";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ScreenError } from "../../components/QueryState";
import { Screen } from "../../components/Screen";
import { Segmented } from "../../components/Segmented";
import { Skeleton } from "../../components/Skeleton";
import { SummaryRow } from "../../components/SummaryRow";
import { TabBar } from "../../components/TabBar";
import { forward } from "../../lib/nav";
import { openLink } from "../../lib/telegram";
import { useT } from "../../texts";
import type { Lang } from "../../../../shared/types";

export function Profile() {
  const t = useT();
  const me = useMe();
  const patchMe = usePatchMe();
  const m = me.data;

  return (
    <Screen>
      <div className="flex flex-col gap-4 px-4 pb-6 pt-4">
        <h1 className="t-display">{t("tab.profile")}</h1>
        {me.error ? (
          <ScreenError error={me.error} onRetry={() => me.refetch()} />
        ) : !m ? (
          <Skeleton className="h-28 w-full rounded-lg" />
        ) : (
          <>
            <Card className="px-4 py-1.5">
              <div className="divide-y divide-border">
                <SummaryRow label={t("s.contact.name")} value={m.clientName ?? m.firstName} />
                {m.phone && <SummaryRow label={t("s.profile.phone")} value={<span className="tnum">{m.phone}</span>} />}
              </div>
            </Card>

            <section className="flex flex-col gap-2">
              <h2 className="t-footnote font-semibold text-text-muted">{t("s.profile.lang")}</h2>
              <Segmented<Lang>
                value={t.lang}
                onChange={(lang) => patchMe.mutate({ lang })}
                options={[
                  { value: "uk", label: t("lang.uk") },
                  { value: "en", label: t("lang.en") },
                ]}
              />
            </section>

            {(m.roles.admin || m.roles.masterId) && (
              <div className="flex gap-2">
                {m.roles.admin && (
                  <Button variant="soft" className="flex-1" icon={<Settings size={18} aria-hidden="true" />} onClick={() => forward("/admin")}>
                    {t("s.profile.admin")}
                  </Button>
                )}
                {m.roles.masterId && (
                  <Button variant="soft" className="flex-1" icon={<CalendarCheck size={18} aria-hidden="true" />} onClick={() => forward("/master")}>
                    {t("s.profile.master")}
                  </Button>
                )}
              </div>
            )}

            {m.mode === "demo" && (
              <div className="flex flex-col gap-3 rounded-lg bg-accent p-4 text-on-accent">
                <span className="flex items-center gap-2 t-headline">
                  <Sparkles size={20} aria-hidden="true" />
                  {t("s.profile.dev")}
                </span>
                <p className="t-callout">{t("s.profile.dev.text")}</p>
                {m.devLinks.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {m.devLinks.map((l) => (
                      <Button key={l.url} variant="soft" block icon={l.label.toLowerCase() === "telegram" ? <MessageCircle size={18} aria-hidden="true" /> : undefined} onClick={() => openLink(l.url)}>
                        {l.label.toLowerCase() === "telegram" ? t("s.profile.dev.telegram") : l.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <TabBar />
    </Screen>
  );
}
