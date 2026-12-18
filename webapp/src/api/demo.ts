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

async function startOver(me: MeDto): Promise<void> {
  resetDraft();
  resetScheduleView();
  // Answers about the old salon that are still on their way must not land in the new one.
  await queryClient.cancelQueries();
  queryClient.setQueryData(keys.me, me);
  setSalonTheme(me.salon.theme);
  await queryClient.resetQueries({ predicate: (q) => q.queryKey[0] !== keys.me[0] });
}

export function useSetPreset() {
  return useMutation({
    mutationFn: (preset: PresetId) => post<{ me: MeDto }>("/demo/preset", { preset }).then((r) => r.me),
    onSuccess: (me) => {
      haptic.medium();
      toast("success", t("t.niche", { salon_name: me.salon.name }));
      return startOver(me);
    },
    onError: (err) => staffErrorToast(err),
  });
}

/**
 * The style repaints at once; the server hears only the last one chosen, one request at a time. Many quick taps do
 * not race one another (an older answer would repaint back) and are not many requests (DM-10).
 */
const sendTheme = latestOnly(
  (theme: ThemeId) => post<{ me: MeDto }>("/demo/theme", { theme }).then((r) => r.me),
  (me) => {
    queryClient.setQueryData(keys.me, me);
    setSalonTheme(me.salon.theme);
    return Promise.all([keys.salon, ["admin", "settings"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  },
  (err) => {
    const saved = queryClient.getQueryData<MeDto>(keys.me)?.salon.theme;
    if (saved) setSalonTheme(saved);
    staffErrorToast(err);
  },
);

/** The style is saved once the taps stop: every save counts against the demo's daily allowance of changes. */
const SETTLE_MS = 800;
let settling: ReturnType<typeof setTimeout> | undefined;

export function useSetDemoTheme() {
  return {
    mutate: (theme: ThemeId) => {
      setSalonTheme(theme);
      clearTimeout(settling);
      settling = setTimeout(() => sendTheme(theme), SETTLE_MS);
    },
  };
}

export function useResetDemo() {
  return useMutation({
    mutationFn: () => post<{ me: MeDto }>("/demo/reset").then((r) => r.me),
    onSuccess: (me) => {
      toast("success", t("t.reset"));
      return startOver(me);
    },
    onError: (err) => staffErrorToast(err),
  });
}
