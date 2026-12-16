// Demo (F-D2, F-D3): another niche, another style, the reset. The server answers with the new /me, so the theme and
// the salon's name change after one request; every other answer in the cache is about the old salon and goes.
import { useMutation } from "@tanstack/react-query";
import type { MeDto, PresetId, ThemeId } from "../../../shared/types";
import { toast } from "../components/Toast";
import { resetDraft } from "../lib/draft";
import { haptic } from "../lib/telegram";
import { resetScheduleView } from "../screens/admin/Schedule";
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

export function useSetDemoTheme() {
  return useMutation({
    mutationFn: (theme: ThemeId) => post<{ me: MeDto }>("/demo/theme", { theme }).then((r) => r.me),
    onMutate: (theme) => {
      const before = queryClient.getQueryData<MeDto>(keys.me)?.salon.theme;
      setSalonTheme(theme);
      return before;
    },
    onSuccess: (me) => {
      queryClient.setQueryData(keys.me, me);
      return Promise.all([keys.salon, ["admin", "settings"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
    onError: (err, _theme, before) => {
      if (before) setSalonTheme(before);
      staffErrorToast(err);
    },
  });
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
