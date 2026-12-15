// Admin hooks of stage 6 part B: services, masters, hours, «Майстер не може працювати», clients.
import { useMutation, useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import type {
  AdminCatalogDto,
  AdminClientCardDto,
  AdminHoursDto,
  categoryInputSchema,
  masterInputSchema,
  serviceInputSchema,
  UnavailableApplyDto,
  UnavailablePreviewDto,
  UnavailableReason,
  WeekRangeDto,
} from "../../../shared/types";
import { toast } from "../components/Toast";
import { t } from "../texts";
import { refreshAll, staffErrorToast } from "./admin";
import { del, get, patch, post, request } from "./client";
import { keys, queryClient } from "./queries";

const enc = encodeURIComponent;
const CATALOG = ["admin", "catalog"];

/** Services, masters and hours also show in the client's app. */
function refreshCatalog(): Promise<unknown> {
  return Promise.all([refreshAll(), queryClient.invalidateQueries({ queryKey: keys.salon })]);
}

export function useCatalog() {
  return useQuery({ queryKey: CATALOG, queryFn: () => get<AdminCatalogDto>("/admin/catalog") });
}

export type ServiceBody = z.input<typeof serviceInputSchema>;
export type MasterBody = z.input<typeof masterInputSchema>;
export type CategoryBody = z.input<typeof categoryInputSchema>;
export type CatalogKind = "services" | "masters" | "categories";
type Saved = { id: string; catalog: AdminCatalogDto };

/** id: null = create. The answer carries the whole fresh catalog. */
export function useSaveItem<B extends ServiceBody | MasterBody | CategoryBody>(kind: CatalogKind) {
  return useMutation({
    mutationFn: (v: { id: string | null; body: B }) => (v.id === null ? post<Saved>(`/admin/${kind}`, v.body) : patch<Saved>(`/admin/${kind}/${enc(v.id)}`, v.body)),
    onSuccess: (r) => queryClient.setQueryData(CATALOG, r.catalog),
    onError: (err) => staffErrorToast(err),
    onSettled: refreshCatalog,
  });
}

/** Errors are the caller's: HAS_BOOKINGS offers to hide instead. */
export function useDeleteItem(kind: CatalogKind) {
  return useMutation({
    mutationFn: (id: string) => del<Saved>(`/admin/${kind}/${enc(id)}`),
    onSuccess: (r) => {
      queryClient.setQueryData(CATALOG, r.catalog);
      toast("success", t("t.adm.deleted"));
    },
    onSettled: refreshCatalog,
  });
}

export function useSaveOrder(kind: CatalogKind) {
  return useMutation({
    mutationFn: (ids: string[]) => request<AdminCatalogDto>("PUT", `/admin/${kind}/order`, { ids }),
    // Shown at once; a failed save puts the old order back.
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: CATALOG });
      const before = queryClient.getQueryData<AdminCatalogDto>(CATALOG);
      if (before) {
        const rows: { id: string }[] = [...before[kind]].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        queryClient.setQueryData(CATALOG, { ...before, [kind]: rows });
      }
      return before;
    },
    onSuccess: (r) => queryClient.setQueryData(CATALOG, r),
    onError: (err, _ids, before) => {
      if (before) queryClient.setQueryData(CATALOG, before);
      staffErrorToast(err);
    },
    onSettled: refreshCatalog,
  });
}

/** How many future bookings hiding would leave behind (E10). */
export function useUpcoming(kind: "services" | "masters", id: string | null, enabled: boolean) {
  return useQuery({ queryKey: ["admin", "upcoming", kind, id], queryFn: () => get<{ n: number }>(`/admin/${kind}/${enc(id ?? "")}/upcoming`).then((r) => r.n), enabled: enabled && id !== null, staleTime: 0 });
}

const hoursKey = (masterId: string) => ["admin", "hours", masterId];

export function useHours(masterId: string) {
  return useQuery({ queryKey: hoursKey(masterId), queryFn: () => get<AdminHoursDto>(`/admin/masters/${enc(masterId)}/hours`) });
}

/** HAS_BOOKINGS (E20) is the caller's. */
export function useSaveHours(masterId: string) {
  return useMutation({
    mutationFn: (week: { hours: WeekRangeDto[]; breaks: WeekRangeDto[] }) => request<AdminHoursDto>("PUT", `/admin/masters/${enc(masterId)}/hours`, week),
    onSuccess: (r) => {
      queryClient.setQueryData(hoursKey(masterId), r);
      toast("success", t("t.adm.saved"));
    },
    onSettled: refreshCatalog,
  });
}

export function useAffected(masterId: string, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "affected", masterId, from, to],
    queryFn: () => post<UnavailablePreviewDto>(`/admin/masters/${enc(masterId)}/unavailable/preview`, { from, to }).then((r) => r.bookings),
    enabled,
    staleTime: 0,
  });
}

export type Decision = { bookingId: string; version: number } & ({ action: "transfer"; toMaster: string } | { action: "cancel" });

/**
 * Applies the decisions one request each: every one is many D1 queries and messages, and a Free plan Worker has
 * 50 per request. The first request also closes the period. Returns how many did not go through.
 */
export function useApplyAway(masterId: string, onProgress: (done: number) => void) {
  return useMutation({
    mutationFn: async (v: { from: string; to: string; reason: UnavailableReason; decisions: Decision[] }) => {
      const url = `/admin/masters/${enc(masterId)}/unavailable/apply`;
      const { decisions, ...period } = v;
      if (decisions.length === 0) await post(url, { ...period, decisions: [] });
      let failed = 0;
      for (const [i, d] of decisions.entries()) {
        const r = await post<UnavailableApplyDto>(url, { ...period, decisions: [d] });
        failed += r.results.filter((x) => !x.ok).length;
        onProgress(i + 1);
      }
      return failed;
    },
    onError: (err) => staffErrorToast(err),
    onSettled: refreshCatalog,
  });
}

const clientKey = (id: string) => ["admin", "client", id];

export function useClientCard(id: string) {
  return useQuery({ queryKey: clientKey(id), queryFn: () => get<AdminClientCardDto>(`/admin/clients/${enc(id)}`), staleTime: 0 });
}

export function useClientAction(id: string) {
  return useMutation({
    mutationFn: (action: "block" | "unblock" | "reset-counters") => post<AdminClientCardDto>(`/admin/clients/${enc(id)}/${action}`),
    onSuccess: (r) => {
      queryClient.setQueryData(clientKey(id), r);
      toast("success", t("t.adm.saved"));
    },
    onError: (err) => staffErrorToast(err),
    onSettled: refreshAll,
  });
}
