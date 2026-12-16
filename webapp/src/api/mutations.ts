// Write actions (06-architecture §7.2) as TanStack mutations. Cancel, reschedule, review and language are optimistic:
// the screen changes at once, and on an error it rolls back and a toast explains (05-design §8, E17).
import { useMutation } from "@tanstack/react-query";
import type { BookingDto, Lang, MeDto } from "../../../shared/types";
import { toast } from "../components/Toast";
import { movedBooking, reviewedBooking, withoutBooking } from "../lib/booking";
import { visitOf } from "../lib/visit";
import { errorKey } from "../components/QueryState";
import { getLang, setLang, text } from "../texts";
import { ApiError, patch, post } from "./client";
import { keys, queryClient } from "./queries";

type Tab = "upcoming" | "past";
type Snapshot = [readonly unknown[], BookingDto[] | undefined][];

/** Changes cached booking lists at once; returns what to put back on an error. */
function optimistic(change: (list: BookingDto[], tab: Tab) => BookingDto[]): Snapshot {
  const saved: Snapshot = [];
  for (const tab of ["upcoming", "past"] as const) {
    const key = keys.my(tab);
    const list = queryClient.getQueryData<BookingDto[]>(key);
    saved.push([key, list]);
    if (list) queryClient.setQueryData(key, change(list, tab));
  }
  return saved;
}

function rollback(saved: Snapshot | undefined): void {
  saved?.forEach(([key, list]) => queryClient.setQueryData(key, list));
}

/** E17/E18 toast; network trouble gets «Спробувати ще раз». */
export function errorToast(err: unknown, retry?: () => void): void {
  const lang = getLang();
  const key = errorKey(err);
  const network = err instanceof ApiError && err.code === "NETWORK";
  toast("error", text(lang, key), network && retry ? { label: text(lang, "e.retry"), onClick: retry } : undefined);
}

const refreshBookings = () => queryClient.invalidateQueries({ queryKey: keys.bookings });

// ---------- Create (S-CONFIRM) ----------

export interface CreateBody {
  services: string[];
  master: string;
  startAt: number;
  name: string;
  payOnSite?: boolean;
  idempotencyKey: string;
}

/** Free time has changed: it must be asked again. */
const forgetTimes = () => ["slots", "availability", "plans"].forEach((key) => queryClient.removeQueries({ queryKey: [key] }));

const onCreated = () => {
  refreshBookings();
  queryClient.invalidateQueries({ queryKey: keys.me });
  forgetTimes();
};

export function useCreateBooking() {
  return useMutation({
    mutationFn: (body: CreateBody) => post<{ booking: BookingDto; payment: { pageUrl: string } | null }>("/bookings", body),
    onSuccess: onCreated,
  });
}

// ---------- A visit to several masters (decision 113) ----------

export interface CreateVisitBody {
  parts: { services: string[]; master: string; startAt: number }[];
  name: string;
  payOnSite?: boolean;
  idempotencyKey: string;
}

export function useCreateVisit() {
  return useMutation({
    mutationFn: (body: CreateVisitBody) => post<{ bookings: BookingDto[]; payment: { pageUrl: string } | null }>("/visits", body),
    onSuccess: onCreated,
  });
}

export function useMoveVisit() {
  return useMutation({
    mutationFn: (v: { id: string; parts: { bookingId: string; startAt: number; master: string }[] }) => post<{ bookings: BookingDto[] }>(`/visits/${v.id}/reschedule`, { parts: v.parts }).then((r) => r.bookings),
    onSettled: () => {
      refreshBookings();
      forgetTimes();
    },
  });
}

// ---------- Payment (S-PAY-WAIT) ----------

/** The bank page of the booking: the open invoice or a new one. */
export function useOpenPayment() {
  return useMutation({ mutationFn: (id: string) => post<{ pageUrl: string }>(`/bookings/${id}/pay`) });
}

export function usePayOnsite() {
  return useMutation({
    mutationFn: (id: string) => post<{ booking: BookingDto }>(`/bookings/${id}/pay-onsite`).then((r) => r.booking),
    onSuccess: (b) => {
      queryClient.setQueryData(["booking", b.id], b);
      refreshBookings();
    },
  });
}

// ---------- Cancel (D-CANCEL) ----------

/** One booking, or with `whole` all that is left of the visit it belongs to. */
export interface CancelWhat {
  id: string;
  whole: boolean;
}
const sendCancel = (v: CancelWhat) => post<{ late: boolean; refundMinor: number }>(`/${v.whole ? "visits" : "bookings"}/${v.id}/cancel`);
const hideCancelled = (v: CancelWhat) =>
  optimistic((list, tab) => {
    if (tab !== "upcoming") return list;
    const gone = v.whole ? visitOf(list, v.id) : [];
    return gone.length > 0 ? list.filter((b) => !gone.includes(b)) : withoutBooking(list, v.id);
  });

export function useCancelBooking() {
  return useMutation({
    mutationFn: sendCancel,
    onMutate: (v) => ({ saved: hideCancelled(v) }),
    onError: (err, v, ctx) => {
      rollback(ctx?.saved);
      errorToast(err, () => retryCancel(v));
    },
    onSettled: () => {
      refreshBookings();
      forgetTimes();
    },
  });
}
// A retry from a toast runs outside React: plain request with the same optimistic steps.
function retryCancel(v: CancelWhat): void {
  const saved = hideCancelled(v);
  sendCancel(v)
    .then(() => toast("success", text(getLang(), "t.cancelled")))
    .catch((err) => {
      rollback(saved);
      errorToast(err);
    })
    .finally(refreshBookings);
}

// ---------- Reschedule (D-RESCH) ----------

export function useRescheduleBooking() {
  return useMutation({
    mutationFn: (v: { id: string; startAt: number; durationMs: number }) => post<{ booking: BookingDto }>(`/bookings/${v.id}/reschedule`, { startAt: v.startAt }).then((r) => r.booking),
    onMutate: (v) => ({
      saved: optimistic((list, tab) => (tab === "upcoming" ? movedBooking(list, v.id, v.startAt, v.durationMs) : list)),
    }),
    onError: (_err, _v, ctx) => rollback(ctx?.saved),
    onSettled: () => {
      refreshBookings();
      forgetTimes();
    },
  });
}

// ---------- Review (S-REVIEW) ----------

export function useReview() {
  return useMutation({
    mutationFn: (v: { id: string; rating: number; comment?: string }) => post(`/bookings/${v.id}/review`, { rating: v.rating, comment: v.comment }),
    onMutate: (v) => ({ saved: optimistic((list) => reviewedBooking(list, v.id)) }),
    onError: (_err, _v, ctx) => rollback(ctx?.saved),
    onSettled: refreshBookings,
  });
}

// ---------- Profile: language (C-12), name, phone (decision 108) ----------

export function usePatchMe() {
  return useMutation({
    mutationFn: (body: { lang?: Lang; name?: string; phone?: string }) => patch<{ me: MeDto }>("/me", body).then((r) => r.me),
    onMutate: (body) => {
      const prev = queryClient.getQueryData<MeDto>(keys.me);
      const prevLang = getLang();
      if (prev) queryClient.setQueryData<MeDto>(keys.me, { ...prev, ...(body.lang ? { lang: body.lang } : {}), ...(body.name ? { clientName: body.name } : {}) });
      if (body.lang) setLang(body.lang);
      return { prev, prevLang };
    },
    onError: (err, _body, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(keys.me, ctx.prev);
      if (ctx) setLang(ctx.prevLang);
      errorToast(err);
    },
    onSuccess: (me) => queryClient.setQueryData(keys.me, me),
  });
}
