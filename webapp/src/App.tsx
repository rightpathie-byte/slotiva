// App shell: providers, hash routes (deep links #/go/... from the bot), theme + language from /api/me,
// stale session screen (E16), draft restore (E8), offline banner and toasts.
import { QueryClientProvider } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Route, Router, Switch } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import type { MeDto } from "../../shared/types";
import { ApiError, setSessionExpiredHandler } from "./api/client";
import { queryClient, useMe } from "./api/queries";
import { DevLinks } from "./components/DevLinks";
import { EmptyState } from "./components/EmptyState";
import { OfflineBanner } from "./components/OfflineBanner";
import { ScreenError } from "./components/QueryState";
import { Toaster } from "./components/Toast";
import { jump } from "./lib/nav";
import { useOnboarded } from "./lib/onboarding";
import { startParam } from "./lib/telegram";
import { Away } from "./screens/admin/Away";
import { ClientCard } from "./screens/admin/ClientCard";
import { Clients } from "./screens/admin/Clients";
import { Hours } from "./screens/admin/Hours";
import { MasterCard } from "./screens/admin/MasterCard";
import { Masters } from "./screens/admin/Masters";
import { More } from "./screens/admin/More";
import { NewBooking } from "./screens/admin/NewBooking";
import { Schedule } from "./screens/admin/Schedule";
import { Services as AdminServices } from "./screens/admin/Services";
import { Settings } from "./screens/admin/Settings";
import { SheetsConnect } from "./screens/admin/SheetsConnect";
import { Stats } from "./screens/admin/Stats";
import { Today } from "./screens/admin/Today";
import { Confirm } from "./screens/client/Confirm";
import { Contact } from "./screens/client/Contact";
import { Go } from "./screens/client/Go";
import { Home } from "./screens/client/Home";
import { MyBookings } from "./screens/client/MyBookings";
import { Onboarding } from "./screens/client/Onboarding";
import { Parts } from "./screens/client/Parts";
import { PayWait } from "./screens/client/PayWait";
import { Profile } from "./screens/client/Profile";
import { Review } from "./screens/client/Review";
import { Services } from "./screens/client/Services";
import { Success } from "./screens/client/Success";
import { Time } from "./screens/client/Time";
import { MasterDay } from "./screens/master/MasterDay";
import { setLang, useT } from "./texts";
import { setSalonTheme } from "./theme/applyTelegramTheme";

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
  return null;
}

/** Home, or the onboarding once (C-01) — no jump, so there is nothing to flicker. */
function Start() {
  return useOnboarded() ? <Home /> : <Onboarding />;
}

/**
 * Staff screens: anyone else sees the client's home, without an error (F-A1). The server checks roles itself;
 * this only picks the screen.
 */
function Staff({ role, children }: { role: "admin" | "master"; children: ReactNode }) {
  const me = useMe();
  if (me.error && !me.data) {
    return (
      <main className="pt-safe">
        <ScreenError error={me.error} onRetry={() => me.refetch()} />
      </main>
    );
  }
  if (!me.data) return null;
  const allowed = role === "admin" ? me.data.roles.admin : me.data.roles.masterId !== null;
  return allowed ? children : <Start />;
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

function Routes() {
  return (
    <Switch>
      <Route path="/" component={Start} />
      <Route path="/book/services" component={Services} />
      {/* The master is chosen on S-TIME now; a draft saved before that may still point here. */}
      <Route path="/book/master" component={Time} />
      <Route path="/book/time" component={Time} />
      <Route path="/book/parts" component={Parts} />
      <Route path="/book/contact" component={Contact} />
      <Route path="/book/confirm" component={Confirm} />
      <Route path="/book/success/:id" component={Success} />
      <Route path="/pay/:id" component={PayWait} />
      <Route path="/my" component={MyBookings} />
      <Route path="/review/:id" component={Review} />
      <Route path="/profile" component={Profile} />
      <Route path="/go/:payload" component={Go} />
      <Route path="/admin">
        <Staff role="admin">
          <Today />
        </Staff>
      </Route>
      <Route path="/admin/day">
        <Staff role="admin">
          <Schedule />
        </Staff>
      </Route>
      <Route path="/admin/booking/:id">
        <Staff role="admin">
          <Schedule />
        </Staff>
      </Route>
      <Route path="/admin/new">
        <Staff role="admin">
          <NewBooking />
        </Staff>
      </Route>
      <Route path="/admin/more">
        <Staff role="admin">
          <More />
        </Staff>
      </Route>
      <Route path="/admin/stats">
        <Staff role="admin">
          <Stats />
        </Staff>
      </Route>
      <Route path="/admin/settings">
        <Staff role="admin">
          <Settings />
        </Staff>
      </Route>
      <Route path="/admin/settings/:section">
        {({ section }) => (
          <Staff role="admin">
            <Settings section={section} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/sheets">
        <Staff role="admin">
          <SheetsConnect />
        </Staff>
      </Route>
      <Route path="/admin/services">
        <Staff role="admin">
          <AdminServices />
        </Staff>
      </Route>
      <Route path="/admin/masters">
        <Staff role="admin">
          <Masters />
        </Staff>
      </Route>
      <Route path="/admin/clients">
        <Staff role="admin">
          <Clients />
        </Staff>
      </Route>
      <Route path="/admin/masters/:id">
        {({ id }) => (
          <Staff role="admin">
            <MasterCard id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/masters/:id/hours">
        {({ id }) => (
          <Staff role="admin">
            <Hours id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/masters/:id/away">
        {({ id }) => (
          <Staff role="admin">
            <Away id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/clients/:id">
        {({ id }) => (
          <Staff role="admin">
            <ClientCard id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/master">
        <Staff role="master">
          <MasterDay key="day" />
        </Staff>
      </Route>
      <Route path="/master/week">
        <Staff role="master">
          <MasterDay key="week" view="week" />
        </Staff>
      </Route>
      {/* Unknown route (old link, a screen of a later stage) → home. */}
      <Route component={Start} />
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
