// Admin and master API hooks (06-architecture §7.3–7.4). Actions carry the version the screen showed: if somebody
// changed the booking meanwhile, the screen is refreshed and says so (E21).
import { keepPreviousData, useMutation, useQueries, useQuery } from "@tanstack/react-query";
import type { AdminBookingCardDto, AdminBookingDto, AdminClientDto, AdminScheduleDto, InviteDto, MasterScheduleDto, MeDto, TimeOffDto, TimeOffKind } from "../../../shared/types";
import { addDays } from "../../../src/core/time";
import { toast } from "../components/Toast";
import { timeRange, todayIn } from "../lib/format";
import { horizonRanges, weekStart } from "../lib/schedule";
import { getLang, plural, t } from "../texts";
import { ApiError, del, get, post } from "./client";
import { errorToast } from "./mutations";
import { queryClient, salonQuery } from "./queries";

/** New bookings appear on an open schedule without a reload. */
const REFRESH_MS = 60_000;
const enc = encodeURIComponent;

const adminWeekQuery = (monday: string | null) => ({
  queryKey: ["admin", "schedule", monday],
  queryFn: () => get<AdminScheduleDto>(`/admin/schedule?from=${monday}&to=${addDays(monday ?? "", 6)}`),
});
const aheadQuery = ({ from, to }: { from: string; to: string }) => ({
  queryKey: ["admin", "schedule", "ahead", from, to],
  queryFn: () => get<AdminScheduleDto>(`/admin/schedule?from=${from}&to=${to}`),
});
const masterWeekQuery = (monday: string | null) => ({
  queryKey: ["master", "schedule", monday],
  queryFn: () => get<MasterScheduleDto>(`/master/schedule?from=${monday}&to=${addDays(monday ?? "", 6)}`),
});

/**
 * The data of the first screen of each staff role, asked for in the background: switching to the admin or the master
 * then shows the day at once instead of a skeleton. Data fetched in the last 30 s is not asked for again.
 */
export async function prefetchStaff(me: MeDto): Promise<void> {
  if (!me.roles.admin && me.roles.masterId === null) return;
  const salon = await queryClient.ensureQueryData(salonQuery);
  const today = todayIn(salon.timezone);
  const monday = weekStart(today);
  const fresh = { staleTime: 30_000 };
  const jobs: Promise<void>[] = [];
  if (me.roles.admin) {
    jobs.push(queryClient.prefetchQuery({ ...adminWeekQuery(monday), ...fresh }));
    for (const range of horizonRanges(today, salon.rules.horizonDays)) jobs.push(queryClient.prefetchQuery({ ...aheadQuery(range), ...fresh }));
  }
  if (me.roles.masterId !== null) jobs.push(queryClient.prefetchQuery({ ...masterWeekQuery(monday), ...fresh }));
  await Promise.all(jobs);
}

/** Schedule of the week that starts on `monday`. */
export function useAdminWeek(monday: string | null) {
  return useQuery({ ...adminWeekQuery(monday), enabled: monday !== null, refetchInterval: REFRESH_MS });
}

/** Every booking clients could have made from today to the horizon: the ones that wait may be weeks away. */
export function useAdminAhead(today: string, horizonDays: number | undefined): AdminBookingDto[] {
  return useQueries({
    queries: horizonDays === undefined ? [] : horizonRanges(today, horizonDays).map((range) => ({ ...aheadQuery(range), refetchInterval: REFRESH_MS })),
    combine: (all) => all.flatMap((q) => q.data?.bookings ?? []),
  });
}

const cardQuery = (id: string | null) => ({ queryKey: ["admin", "booking", id], queryFn: () => get<AdminBookingCardDto>(`/admin/bookings/${enc(id ?? "")}`), enabled: id !== null });

export function useAdminCard(id: string | null) {
  return useQuery({ ...cardQuery(id), staleTime: 0 });
}

/** The other bookings of a visit, loaded ahead: the next slide is ready when it comes into view. */
export function usePreloadCards(ids: readonly string[]): void {
  useQueries({ queries: ids.map((id) => ({ ...cardQuery(id), staleTime: 60_000 })) });
}

export function useClientSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "clients", q],
    queryFn: () => get<{ clients: AdminClientDto[] }>(`/admin/clients?q=${enc(q)}`).then((r) => r.clients),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useMasterWeek(monday: string | null) {
  return useQuery({ ...masterWeekQuery(monday), enabled: monday !== null, refetchInterval: REFRESH_MS });
}

/** Everything a staff action may have changed, the client's own screens included (demo: the same person). */
export function refreshAll(): Promise<unknown> {
  for (const key of ["slots", "availability", "nearest", "plans"]) queryClient.removeQueries({ queryKey: [key] });
  return Promise.all([["admin"], ["master"], ["bookings"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** Codes of staff actions → words; the rest is the common E17/E18 toast. */
export function staffErrorToast(err: unknown, ctx: { tz?: string; master?: string } = {}): void {
  if (err instanceof ApiError) {
    const d = err.details as { client?: string; startAt?: number; endAt?: number; n?: number; fields?: string[] };
    if (err.code === "VERSION_CONFLICT" || (err.code === "VALIDATION" && d.fields?.includes("status"))) return toast("info", t("e.version"));
    if (err.code === "NOT_FOUND") return toast("info", t("e.version"));
    if (err.code === "OVERLAP") {
      const full = d.client && d.startAt && d.endAt && ctx.tz;
      return toast("error", full ? t("e.overlap", { client: d.client!, time_range: timeRange(d.startAt!, d.endAt!, ctx.tz!, getLang()) }) : t("e.overlap.short"));
    }
    if (err.code === "OUT_OF_HOURS" && ctx.master) return toast("error", t("e.out_of_hours", { master: ctx.master }));
    if (err.code === "HAS_BOOKINGS") return toast("error", plural(getLang(), "adm.block.busy", d.n ?? 1));
    if (err.code === "VALIDATION" && d.fields?.includes("client.phone")) return toast("error", t("adm.new.bad_phone"));
  }
  errorToast(err);
}

export type BookingAction = "arrived" | "no-show" | "cancel" | "approve" | "decline" | "reschedule";

/** An action on a booking; `as` picks the admin or the master route. */
export function useBookingAction(as: "admin" | "master", ctx: { tz?: string; master?: string } = {}) {
  return useMutation({
    mutationFn: (v: { id: string; action: BookingAction; version: number; startAt?: number; master?: string; scope?: "one" | "visit" }) => {
      const { id, action, ...body } = v;
      return post<{ booking: AdminBookingDto; noShows?: number | null }>(`/${as}/bookings/${enc(id)}/${action}`, body);
    },
    onSuccess: (r, v) => {
      if (v.action === "no-show" && r.noShows) toast("success", plural(getLang(), "t.adm.no_show", r.noShows));
      else toast("success", t("t.adm.saved"));
    },
    onError: (err) => staffErrorToast(err, ctx),
    onSettled: refreshAll,
  });
}

/** Demo only: the reminder comes to the chat at once. */
export function useRemindNow() {
  return useMutation({
    mutationFn: (id: string) => post<{ ok: true }>(`/admin/bookings/${enc(id)}/remind-now`),
    onSuccess: () => toast("success", t("t.adm.reminded")),
    onError: (err) => staffErrorToast(err),
  });
}

export interface NewBookingBody {
  client: { id: string } | { name: string; phone: string };
  services: string[];
  master: string;
  startAt: number;
  idempotencyKey: string;
}

export function useAdminCreate() {
  return useMutation({ mutationFn: (body: NewBookingBody) => post<{ booking: AdminBookingDto }>("/admin/bookings", body), onSettled: refreshAll });
}

export interface NewVisitBody {
  client: NewBookingBody["client"];
  parts: { services: string[]; master: string; startAt: number }[];
  idempotencyKey: string;
}

/** Several masters in one visit: all parts or none. */
export function useAdminCreateVisit() {
  return useMutation({ mutationFn: (body: NewVisitBody) => post<{ bookings: AdminBookingDto[] }>("/admin/visits", body), onSettled: refreshAll });
}

/** `silent`: the caller shows errors itself. */
export function useBlockTime({ silent = false } = {}) {
  return useMutation({
    mutationFn: ({ masterId, ...body }: { masterId: string; startAt: number; endAt: number; note?: string; kind?: TimeOffKind }) => post<{ timeOff: TimeOffDto }>(`/admin/masters/${enc(masterId)}/time-off`, body),
    onSuccess: () => toast("success", t("adm.block.closed")),
    onError: (err) => !silent && staffErrorToast(err),
    onSettled: refreshAll,
  });
}

export function useOpenTime() {
  return useMutation({
    mutationFn: (o: TimeOffDto) => del(`/admin/masters/${enc(o.masterId)}/time-off/${enc(o.id)}`),
    onSuccess: () => toast("success", t("t.adm.opened")),
    onError: (err) => staffErrorToast(err),
    onSettled: refreshAll,
  });
}

/** masterId: null = an admin invite. */
export function useInvite() {
  return useMutation({
    mutationFn: (masterId: string | null) => post<InviteDto>(masterId ? `/admin/masters/${enc(masterId)}/invite` : "/admin/admins/invite"),
    onError: (err) => errorToast(err),
  });
}
