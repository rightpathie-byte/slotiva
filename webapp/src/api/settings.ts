// Hooks of stage 7: statistics, salon settings, Google Sheets.
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import type { AdminSettingsDto, MeDto, SalonDto, SettingsPatch, SheetsDto, StatsDto, ThemeId } from "../../../shared/types";
import { toast } from "../components/Toast";
import { t } from "../texts";
import { setSalonTheme } from "../theme/applyTelegramTheme";
import { staffErrorToast } from "./admin";
import { ApiError, get, patch, post } from "./client";
import { keys, queryClient } from "./queries";

const SETTINGS = ["admin", "settings"];
const SHEETS = ["admin", "sheets"];

export function useStats(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "stats", from, to],
    queryFn: () => get<StatsDto>(`/admin/stats?from=${from}&to=${to}`),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useSettings() {
  return useQuery({ queryKey: SETTINGS, queryFn: () => get<AdminSettingsDto>("/admin/settings") });
}

/** The theme on the screen and in the cached answers, so that nothing paints the old one again. */
function showTheme(theme: ThemeId): void {
  queryClient.setQueryData<MeDto>(keys.me, (me) => me && { ...me, salon: { ...me.salon, theme } });
  queryClient.setQueryData<SalonDto>(keys.salon, (s) => s && { ...s, theme });
  setSalonTheme(theme);
}

/** Every change is saved at once (F-A12): shown immediately, rolled back on an error. */
export function useSaveSettings() {
  return useMutation({
    mutationKey: SETTINGS,
    mutationFn: (body: SettingsPatch) => patch<AdminSettingsDto>("/admin/settings", body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: SETTINGS });
      const before = queryClient.getQueryData<AdminSettingsDto>(SETTINGS);
      if (before) {
        queryClient.setQueryData<AdminSettingsDto>(SETTINGS, {
          ...before,
          salon: { ...before.salon, ...body.salon },
          rules: { ...before.rules, ...body.rules },
          theme: body.theme ?? before.theme,
        });
      }
      if (body.theme) showTheme(body.theme);
      return before;
    },
    onSuccess: () => toast("success", t("t.adm.saved")),
    onError: (err, body, before) => {
      if (before) {
        queryClient.setQueryData(SETTINGS, before);
        if (body.theme) showTheme(before.theme);
      }
      const fields = err instanceof ApiError && err.code === "VALIDATION" ? ((err.details as { fields?: string[] }).fields ?? []) : [];
      if (fields.includes("salon.phone")) toast("error", t("adm.new.bad_phone"));
      else if (fields.includes("salon.instagram")) toast("error", t("adm.set.bad_instagram"));
      else staffErrorToast(err);
    },
    // Several quick changes: read the result once, after the last one.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: SETTINGS }) > 1) return;
      for (const key of ["slots", "availability", "nearest"]) queryClient.removeQueries({ queryKey: [key] });
      return Promise.all([SETTINGS, keys.salon, keys.me, ["admin", "stats"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}

export function useSheets() {
  return useQuery({ queryKey: SHEETS, queryFn: () => get<SheetsDto>("/admin/sheets") });
}

/** Errors are the caller's: they belong under the link field. */
export function useConnectSheet() {
  return useMutation({
    mutationFn: (link: string) => post<SheetsDto>("/admin/sheets/connect", { link }),
    onSuccess: (r) => queryClient.setQueryData(SHEETS, r),
  });
}
