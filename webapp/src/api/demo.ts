// Demo (F-D2, F-D3): another niche, another style, the reset. The server answers with the new /me, so the theme and
// the salon's name change after one request; every other answer in the cache is about the old salon and goes.
import { useMutation } from "@tanstack/react-query";
import { latestOnly } from "../lib/latestOnly";
import type { MeDto, PresetId, ThemeId } from "../../../shared/types";
import { toast } from "../components/Toast";
import { resetDraft } from "../lib/draft";
import { haptic } from "../lib/telegram";
import { resetScheduleView } from "../lib/scheduleView";
import { t } from "../texts";
import { setSalonTheme } from "../theme/applyTelegramTheme";
import { staffErrorToast } from "./admin";
import { post } from "./client";
import { keys, queryClient } from "./queries";

/** Every saving counts against the demo's daily allowance of changes, so the style is saved once the taps stop. */
const SETTLE_MS = 800;

/** Paints the style the server has: the saving failed, or it was cancelled and the next change failed. */
function restoreTheme(): void {
  const saved = queryClient.getQueryData<MeDto>(keys.me)?.salon.theme;
  if (saved) setSalonTheme(saved);
  // An overtaken saving may have reached the server: /me tells the truth.
  void queryClient.invalidateQueries({ queryKey: keys.me });
}

/** The style repaints at once; the server hears only the last one chosen (DM-10). */
const themeSaver = latestOnly(
  (theme: ThemeId) => post<{ me: MeDto }>("/demo/theme", { theme }).then((r) => r.me),
  (me) => {
    queryClient.setQueryData(keys.me, me);
    for (const queryKey of [keys.salon, ["admin", "settings"]]) void queryClient.invalidateQueries({ queryKey });
  },
  (err) => {
    restoreTheme();
    staffErrorToast(err);
  },
  SETTLE_MS,
);

export function useSetDemoTheme() {
  return {
    mutate: (theme: ThemeId) => {
      setSalonTheme(theme);
      themeSaver.choose(theme);
    },
  };
}

async function startOver(me: MeDto): Promise<void> {
  resetDraft();
  resetScheduleView();
  // Answers about the old salon that are still on their way must not land in the new one.
  await queryClient.cancelQueries();
  queryClient.setQueryData(keys.me, me);
  setSalonTheme(me.salon.theme);
  await queryClient.resetQueries({ predicate: (q) => q.queryKey[0] !== keys.me[0] });
}

/** A new niche and the reset bring their own style: one chosen a moment before must not land on top of it. */
async function afterTheme(send: () => Promise<{ me: MeDto }>): Promise<MeDto> {
  await themeSaver.cancel();
  return (await send()).me;
}

export function useSetPreset() {
  return useMutation({
    mutationFn: (preset: PresetId) => afterTheme(() => post<{ me: MeDto }>("/demo/preset", { preset })),
    onSuccess: (me) => {
      haptic.medium();
      toast("success", t("t.niche", { salon_name: me.salon.name }));
      return startOver(me);
    },
    onError: (err) => {
      restoreTheme();
      staffErrorToast(err);
    },
  });
}

export function useResetDemo() {
  return useMutation({
    mutationFn: () => afterTheme(() => post<{ me: MeDto }>("/demo/reset")),
    onSuccess: (me) => {
      toast("success", t("t.reset"));
      return startOver(me);
    },
    onError: (err) => {
      restoreTheme();
      staffErrorToast(err);
    },
  });
}
