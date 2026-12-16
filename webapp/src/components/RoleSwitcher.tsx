// Demo only (F-D2): the capsule «Ви: Клієнт» on every screen and its sheet — role, niche, style.
import { CalendarCheck, Car, Check, ChevronDown, HandHeart, LayoutDashboard, Scissors, Sparkles, UserRound } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { PRESETS, THEMES, type PresetId } from "../../../shared/types";
import { useSetDemoTheme, useSetPreset } from "../api/demo";
import { useMe } from "../api/queries";
import { jump } from "../lib/nav";
import { roleOf } from "../lib/role";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { useThemeId } from "../theme/useTheme";
import { BottomSheet } from "./BottomSheet";
import { Segmented } from "./Segmented";

const ROLES = [
  { id: "client", path: "/", icon: UserRound },
  { id: "admin", path: "/admin", icon: LayoutDashboard },
  { id: "master", path: "/master", icon: CalendarCheck },
] as const;

const NICHE_ICON = { salon: Sparkles, barbershop: Scissors, sto: Car, clinic: HandHeart } as const satisfies Record<PresetId, unknown>;

export function RoleSwitcher({ className = "" }: { className?: string }) {
  const t = useT();
  const me = useMe().data;
  const [path] = useLocation();
  const [open, setOpen] = useState(false);
  const theme = useThemeId();
  const setTheme = useSetDemoTheme();
  if (me?.mode !== "demo") return null;
  const role = roleOf(path);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          haptic.light();
          setOpen(true);
        }}
        className={`pressable inline-flex h-9 max-w-[calc(100%-32px)] items-center gap-1 rounded-full border border-border bg-surface pl-3.5 pr-2.5 t-footnote font-semibold text-text ${className}`}
      >
        <span className="truncate">{t("demo.you", { role: t(`demo.role.${role}`) })}</span>
        <ChevronDown size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t("demo.title")}>
        <div className="flex flex-col gap-6">
          <div role="radiogroup" aria-label={t("demo.title")} className="flex flex-col gap-2">
            {ROLES.map(({ id, path: to, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={id === role}
                onClick={() => {
                  haptic.select();
                  setOpen(false);
                  if (id !== role) jump(to);
                }}
                className={`pressable flex min-h-14 items-center gap-3 rounded-md border px-4 text-left ${id === role ? "border-accent bg-surface-soft" : "border-border bg-surface"}`}
              >
                <Icon size={20} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="t-body min-w-0 flex-1 font-semibold">
                  {t(`demo.role.${id}`)} <span className="t-callout font-normal text-text-muted">— {t(`demo.role.${id}.hint`)}</span>
                </span>
                {id === role && <Check size={18} className="shrink-0 text-accent" aria-hidden="true" />}
              </button>
            ))}
          </div>
          <section className="flex flex-col gap-2">
            <h3 className="t-footnote font-semibold text-text-muted">{t("demo.niche")}</h3>
            <NichePicker onDone={() => setOpen(false)} />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="t-footnote font-semibold text-text-muted">{t("adm.set.style")}</h3>
            <Segmented value={theme} options={THEMES.map((id) => ({ value: id, label: t(`theme.${id}`) }))} onChange={(id) => setTheme.mutate(id)} />
          </section>
        </div>
      </BottomSheet>
    </>
  );
}

/** Four niches; a tap replaces the demo data and the theme. The role stays. Also in the settings. */
export function NichePicker({ onDone }: { onDone?: () => void }) {
  const t = useT();
  const current = useMe().data?.salon.preset;
  const [path] = useLocation();
  const set = useSetPreset();
  const choose = (preset: PresetId) => {
    if (preset === current || set.isPending) return;
    haptic.select();
    set.mutate(preset, {
      onSuccess: () => {
        onDone?.();
        // A step of the booking or a card of the old salon has nothing to show any more.
        const home = ROLES.find((r) => r.id === roleOf(path))?.path ?? "/";
        if (path !== "/admin/settings") jump(home);
      },
    });
  };
  return (
    <>
      <div role="radiogroup" aria-label={t("demo.niche")} aria-busy={set.isPending} className="grid grid-cols-2 gap-2">
        {PRESETS.map((id) => {
          const Icon = NICHE_ICON[id];
          const on = set.isPending ? set.variables === id : id === current;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={set.isPending}
              onClick={() => choose(id)}
              className={`pressable flex min-h-12 min-w-0 items-center gap-2 rounded-md border px-3 text-left ${on ? "border-accent bg-surface-soft" : "border-border bg-surface"} ${set.isPending && !on ? "opacity-40" : ""}`}
            >
              <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="t-callout truncate font-semibold">{t(`demo.niche.${id}`)}</span>
            </button>
          );
        })}
      </div>
      <p className="t-footnote text-text-muted">{t("demo.niche.hint")}</p>
    </>
  );
}
