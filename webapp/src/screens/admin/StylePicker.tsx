// «Стиль» (F-A12): three miniature home screens, each painted with the tokens of its own theme.
// A tap repaints the whole app at once (≤ 250 ms), without a restart.
import { Check } from "lucide-react";
import { useEffect } from "react";
import { THEMES, type ThemeId } from "../../../../shared/types";
import { haptic } from "../../lib/telegram";
import { useT } from "../../texts";
import { useThemeId, useThemeMode } from "../../theme/useTheme";
import { loadThemeFonts } from "../../theme/fonts";

export function StylePicker({ salonName, onPick }: { salonName: string; onPick: (theme: ThemeId) => void }) {
  const t = useT();
  const current = useThemeId();
  const mode = useThemeMode();
  useEffect(() => THEMES.forEach(loadThemeFonts), []);
  return (
    <div role="radiogroup" aria-label={t("adm.set.style")} className="grid grid-cols-3 gap-2.5">
      {THEMES.map((id) => {
        const on = id === current;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => {
              if (on) return;
              haptic.medium();
              onPick(id);
            }}
            className="pressable flex min-w-0 flex-col items-center gap-2"
          >
            <span className={`relative block w-full rounded-md border-2 p-0.5 ${on ? "border-accent" : "border-transparent"}`}>
              <MiniHome theme={id} mode={mode} name={salonName} cta={t("s.home.cta")} />
              {on && (
                <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-on-accent">
                  <Check size={14} strokeWidth={3} aria-hidden="true" />
                </span>
              )}
            </span>
            <span className={`t-footnote ${on ? "font-bold text-accent" : "font-semibold"}`}>{t(`theme.${id}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

function MiniHome({ theme, mode, name, cta }: { theme: ThemeId; mode: string; name: string; cta: string }) {
  return (
    <span
      data-theme={theme}
      data-mode={mode}
      aria-hidden="true"
      className="theme-preview flex aspect-[3/5] w-full flex-col overflow-hidden rounded-sm border border-border bg-bg font-sans text-text"
    >
      <span className="block h-[26%] shrink-0 bg-cover" />
      <span className="mx-1.5 -mt-3 block rounded-[8px] border border-border bg-surface px-1.5 py-1 text-left">
        <span className="block truncate font-serif text-[12px] font-bold leading-4">{name}</span>
        <span className="mt-1 block h-1 w-2/3 rounded-full bg-border-dashed" />
      </span>
      <span className="mx-1.5 mt-1.5 block h-[15%] rounded-[8px] bg-ticket-bg p-1.5">
        <span className="block h-1 w-1/2 rounded-full bg-ticket-text" />
      </span>
      <span className="mx-1.5 mt-1.5 grid flex-1 grid-cols-2 gap-1">
        <span className="rounded-[6px] bg-surface-soft" />
        <span className="rounded-[6px] bg-surface-soft" />
      </span>
      <span className="m-1.5 block truncate rounded-full bg-cta-bg px-1 text-center text-[9px] font-semibold leading-5 text-cta-text">{cta}</span>
    </span>
  );
}
