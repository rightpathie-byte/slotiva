// Demo only (F-D2): the capsule «Демо» on the main screens and its sheet — role, niche, style.
import { CalendarCheck, Car, Check, Eye, HandHeart, LayoutDashboard, Scissors, Sparkles, UserRound } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { PRESETS, THEMES } from "../../../shared/constants";
import type { PresetId } from "../../../shared/types";
import { useSetDemoTheme, useSetPreset } from "../api/demo";
import { useMe } from "../api/queries";
import { jump } from "../lib/nav";
import { roleOf } from "../lib/role";
import { haptic } from "../lib/telegram";
import { useT } from "../texts";
import { useThemeId } from "../theme/useTheme";
import { BottomSheet } from "./BottomSheet";
import { IconTile } from "./IconTile";
import { InfoRow } from "./InfoRow";
import { Segmented } from "./Segmented";

const ROLES = [
  { id: "client", path: "/", icon: UserRound },
  { id: "admin", path: "/admin", icon: LayoutDashboard },
  { id: "master", path: "/master", icon: CalendarCheck },
] as const;

/** A chosen option on the page: an accent ring instead of a border, so nothing moves. */
const RING = "ring-2 ring-inset ring-accent";

const NICHE_ICON = { salon: Sparkles, barbershop: Scissors, sto: Car, clinic: HandHeart } as const satisfies Record<PresetId, unknown>;

/** The sheet itself: opened by the capsule and by «Подивитися як» in the profile. */
export function DemoSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [path] = useLocation();
  const theme = useThemeId();
  const setTheme = useSetDemoTheme();
  const role = roleOf(path);
  return (
    <BottomSheet open={open} onClose={onClose} title={t("demo.title")}>
      <div className="flex flex-col gap-2">
        <div role="radiogroup" aria-label={t("demo.title")} className="flex flex-col gap-2">
          {ROLES.map(({ id, path: to, icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === role}
              onClick={() => {
                haptic.select();
                onClose();
                if (id !== role) jump(to);
              }}
              className={`pressable rounded-[20px] bg-surface px-3.5 py-2.5 ${id === role ? RING : ""}`}
            >
              <InfoRow left={<IconTile icon={icon} size={42} />} value={t(`demo.role.${id}`)} note={t(`demo.role.${id}.hint`)} right={id === role && <Check size={22} strokeWidth={2.6} className="shrink-0 text-accent" aria-hidden="true" />} />
            </button>
          ))}
        </div>
        <h3 className="t-footnote px-2 pt-2 font-semibold text-text-muted">{t("demo.niche")}</h3>
        <NichePicker onDone={onClose} />
        <h3 className="t-footnote px-2 pt-2 font-semibold text-text-muted">{t("adm.set.style")}</h3>
        <Segmented value={theme} options={THEMES.map((id) => ({ value: id, label: t(`theme.${id}`) }))} onChange={(id) => setTheme.mutate(id)} />
      </div>
    </BottomSheet>
  );
}

export function RoleSwitcher({ className = "" }: { className?: string }) {
  const t = useT();
  const demo = useMe().data?.mode === "demo";
  const [open, setOpen] = useState(false);
  if (!demo) return null;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          haptic.light();
          setOpen(true);
        }}
        className={`pressable t-footnote inline-flex h-11 items-center gap-1.5 rounded-[22px] bg-surface px-3.5 font-semibold text-text ${className}`}
      >
        <Eye size={16} aria-hidden="true" />
        {t("demo.capsule")}
      </button>
      <DemoSheet open={open} onClose={() => setOpen(false)} />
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
        if (!path.startsWith("/admin/settings")) jump(home);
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
              className={`pressable flex h-[50px] min-w-0 items-center gap-2 rounded-[18px] bg-fill px-3 text-left ${on ? RING : ""} ${set.isPending && !on ? "opacity-40" : ""}`}
            >
              <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="t-callout truncate font-semibold">{t(`demo.niche.${id}`)}</span>
            </button>
          );
        })}
      </div>
      <p className="t-footnote px-2 text-text-muted">{t("demo.niche.hint")}</p>
    </>
  );
}
