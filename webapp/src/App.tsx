// App shell: providers, hash routes (deep links #/go/... from the bot), theme + language from /api/me,
// stale session screen (E16), draft restore (E8), offline banner and toasts.
import { QueryClientProvider } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { lazy, Suspense, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Route, Router, Switch } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import type { MeDto } from "../../shared/types";
import { prefetchStaff } from "./api/admin";
import { ApiError, setSessionExpiredHandler } from "./api/client";
import { queryClient, salonQuery, useMe } from "./api/queries";
import { DevLinks } from "./components/DevLinks";
import { EmptyState } from "./components/EmptyState";
import { OfflineBanner } from "./components/OfflineBanner";
import { Skeleton } from "./components/Skeleton";
import { Toaster } from "./components/Toast";
import { jump } from "./lib/nav";
import { useOnboarded } from "./lib/onboarding";
import { startParam } from "./lib/telegram";
import { warmUp } from "./lib/warmUp";
import { Home } from "./screens/client/Home";
import { Onboarding } from "./screens/client/Onboarding";
import { setLang, useT } from "./texts";
import { setSalonTheme } from "./theme/applyTelegramTheme";

/** Every client screen after the first one: the first drawing does not wait for them. */
const loadClient = () => import("./screens/ClientRoutes");
const ClientRoutes = lazy(() => loadClient().then((m) => ({ default: m.ClientRoutes })));

/** The salon's side is a separate file: clients never download it. */
const loadStaff = () => import("./screens/StaffRoutes");
const StaffRoutes = lazy(() => loadStaff().then((m) => ({ default: m.StaffRoutes })));

// ---------- E16: one flag for the whole app ----------
let expired = false;
const expiredListeners = new Set<() => void>();
setSessionExpiredHandler(() => {
  expired = true;
  expiredListeners.forEach((l) => l());
});
const useExpired = () =>
  useSyncExternalStore(
    (cb) => {
      expiredListeners.add(cb);
      return () => expiredListeners.delete(cb);
    },
    () => expired,
  );

/** A deep link (?startapp=) to open instead of the home screen. */
function deepLinkRoute(): string | null {
  const p = startParam();
  if (p === "book") return "/book/services";
  if (p === "my") return "/my";
  if (p === "admin") return "/admin";
  if (p && /^(rebook|resch|bk)_[\w:-]+$/.test(p)) return `/go/${p}`;
  return null;
}

/**
 * Start: the screen the bot's button named (home by default), or a ?startapp= deep link. Never an automatic jump
 * elsewhere: an unfinished draft (E8) is offered as a «Продовжити запис» card on the home screen (decision #51).
 */
function useInitialRoute(): void {
  useEffect(() => {
    const link = deepLinkRoute();
    if (link) jump(link);
  }, []);
}

/** Applies the salon theme and the user's language as soon as /me answers. */
function MeSync() {
  const me = useMe();
  useEffect(() => {
    if (!me.data) return;
    setSalonTheme(me.data.salon.theme);
    setLang(me.data.lang);
  }, [me.data]);
  // While the first screen (or the onboarding) is being read: the salon with its cover, then the next screens.
  const known = !!me.data;
  useEffect(() => {
    if (!known) return;
    void queryClient
      .ensureQueryData(salonQuery)
      .then((s) => {
        if (s.cover) new Image().src = s.cover;
      })
      .catch(() => {}) // the home screen shows the error itself
      .then(() => warmUp(loadClient));
  }, [known]);
  // An admin or a master gets their part in the background, so that switching to it does not wait.
  const staff = !!me.data && (me.data.roles.admin || me.data.roles.masterId !== null);
  useEffect(() => {
    if (!staff) return;
    const id = setTimeout(() => {
      void warmUp(loadStaff);
      if (me.data) void prefetchStaff(me.data).catch(() => {});
    }, 1500);
    return () => clearTimeout(id);
    // Once per opening and per salon (a new niche is a new salon), not on every refresh of /me.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, me.data?.salon.preset]);
  return null;
}

/** Home, or the onboarding once (C-01) — no jump, so there is nothing to flicker. */
function Start() {
  return useOnboarded() ? <Home /> : <Onboarding />;
}

/** The day's limit of new sandboxes is reached: nothing would load, so one screen with the developer's contacts. */
function DemoGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { data, error } = useMe();
  if (data || !(error instanceof ApiError) || error.code !== "DEMO_BUSY") return children;
  return (
    <main className="pt-safe px-4">
      <EmptyState icon={Clock} text={t("e.demo_busy")} />
      <DevLinks links={(error.details.links as MeDto["devLinks"] | undefined) ?? []} />
    </main>
  );
}

/** A tap before the next screens have arrived: their outline, not a blank page (05-design §8). */
function ScreenLoading() {
  return (
    <main className="pt-safe flex flex-col gap-2.5 px-3">
      <Skeleton className="mt-3 h-10 w-2/3" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </main>
  );
}

function Routes() {
  return (
    <Switch>
      <Route path="/" component={Start} />
      <Route path={/^\/(?:admin|master)(?:\/|$)/}>
        <Suspense fallback={null}>
          <StaffRoutes otherwise={<Start />} />
        </Suspense>
      </Route>
      <Route>
        <Suspense fallback={<ScreenLoading />}>
          <ClientRoutes otherwise={<Start />} />
        </Suspense>
      </Route>
    </Switch>
  );
}

export function App() {
  const isExpired = useExpired();
  const t = useT();
  useInitialRoute();

  return (
    <QueryClientProvider client={queryClient}>
      <Router hook={useHashLocation}>
        <MeSync />
        {isExpired ? (
          <main className="pt-safe">
            <EmptyState icon={Clock} text={t("e.session")} />
          </main>
        ) : (
          <DemoGate>
            <Routes />
          </DemoGate>
        )}
        <OfflineBanner />
        <Toaster />
      </Router>
    </QueryClientProvider>
  );
}
