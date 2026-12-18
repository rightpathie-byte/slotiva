// TanStack Query hooks over the client API (06-architecture §7.2).
import { QueryClient, useQuery } from "@tanstack/react-query";
import type { AvailabilityDayDto, BookingDto, DaySlotsDto, MeDto, PaymentStateDto, PlanDto, SalonDto } from "../../../shared/types";
import { pickTips, tipDays, type Tip } from "../lib/tips";
import { ApiError, get } from "./client";

export const queryClient = new QueryClient({
  defaultOptions: {
    // Offline, TanStack Query would PAUSE an action and send it when the network is back — after the screen
    // already changed. "always": it runs now, fails with NETWORK, rolls back and offers a retry (E17).
    mutations: { networkMode: "always" },
    queries: {
      networkMode: "always",
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Only network trouble and 5xx are worth retrying; 4xx is an answer.
      retry: (count, err) => count < 2 && err instanceof ApiError && err.code !== "DEMO_BUSY" && (err.code === "NETWORK" || err.status >= 500),
    },
  },
});

export const keys = {
  me: ["me"] as const,
  salon: ["salon"] as const,
  my: (tab: "upcoming" | "past") => ["bookings", tab] as const,
  bookings: ["bookings"] as const,
  availability: (services: string, master: string, from: string, days: number, move: string) => ["availability", services, master, from, days, move] as const,
  slots: (services: string, master: string, date: string, move: string) => ["slots", services, master, date, move] as const,
};

export function useMe() {
  return useQuery({ queryKey: keys.me, queryFn: () => get<{ me: MeDto }>("/me").then((r) => r.me) });
}

export const salonQuery = { queryKey: keys.salon, queryFn: () => get<{ salon: SalonDto }>("/salon").then((r) => r.salon), staleTime: 5 * 60_000 };

export function useSalon() {
  return useQuery(salonQuery);
}

export function useMyBookings(tab: "upcoming" | "past", enabled = true) {
  return useQuery({
    queryKey: keys.my(tab),
    queryFn: () => get<{ bookings: BookingDto[] }>(`/bookings/my?tab=${tab}`).then((r) => r.bookings),
    enabled,
  });
}

/** S-PAY-WAIT: every 3 s while the bank has not answered, and at once when the client returns to the app. */
export function usePayment(id: string) {
  return useQuery({
    queryKey: ["payment", id],
    queryFn: () => get<PaymentStateDto>(`/bookings/${id}/payment`),
    staleTime: 0,
    refetchInterval: (q) => (!q.state.data || q.state.data.bookingStatus === "pending_payment" ? 3_000 : false),
    refetchOnWindowFocus: "always",
  });
}

const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

/** The booking being moved; `whole`: together with the rest of its visit. */
export interface Moving {
  id: string;
  whole: boolean;
}
const movingQs = (m: Moving | null): Record<string, string> => (m ? { move: m.id, ...(m.whole ? { whole: "1" } : {}) } : {});

export function useAvailability(services: string[], master: string, from: string | null, days: number, moving: Moving | null = null) {
  const s = services.join(",");
  return useQuery({
    queryKey: keys.availability(s, master, from ?? "", days, moving?.id ?? ""),
    queryFn: () => get<{ days: AvailabilityDayDto[] }>(`/availability?${qs({ services: s, master, from: from ?? "", days, ...movingQs(moving) })}`).then((r) => r.days),
    enabled: services.length > 0 && !!from,
  });
}

export function useDaySlots(services: string[], master: string, date: string | null, moving: Moving | null = null) {
  const s = services.join(",");
  return useQuery({
    queryKey: keys.slots(s, master, date ?? "", moving?.id ?? ""),
    queryFn: () => get<DaySlotsDto>(`/slots?${qs({ services: s, master, date: date ?? "", ...movingQs(moving) })}`),
    enabled: services.length > 0 && !!date,
  });
}

/** Timetables for a visit to several masters: for these services, or for a visit to be moved. */
export function usePlans(of: { services: string } | { visit: string }) {
  const q = qs(of as Record<string, string>);
  return useQuery({ queryKey: ["plans", q], queryFn: () => get<{ plans: PlanDto[] }>(`/plans?${q}`).then((r) => r.plans) });
}

/** «Найраніше», «Після обіду», «У вихідний» for the services and master. Null while loading. */
export function useTips(services: string[], master: string, tz: string, today: string | null, horizon: number, moving: Moving | null = null): Tip[] | null {
  const avail = useAvailability(services, master, today, horizon, moving);
  const want = tipDays(avail.data ?? []);
  const first = useDaySlots(services, master, want.first, moving);
  const second = useDaySlots(services, master, want.second, moving);
  const weekend = useDaySlots(services, master, want.weekend?.date ?? null, moving);
  if (avail.error) return [];
  if (!avail.data || [first, second, weekend].some((q) => q.isLoading)) return null;
  return pickTips(want, { first: first.data, second: second.data, weekend: weekend.data }, tz);
}
