// Every screen of the admin and the master, loaded as one separate file (App.tsx).
import type { ReactNode } from "react";
import { Route, Switch } from "wouter";
import { useMe } from "../api/queries";
import { ScreenError } from "../components/QueryState";
import { ScreenLoading } from "../components/ScreenLoading";
import { Away } from "./admin/Away";
import { ClientCard } from "./admin/ClientCard";
import { Clients } from "./admin/Clients";
import { Hours } from "./admin/Hours";
import { MasterCard } from "./admin/MasterCard";
import { Masters } from "./admin/Masters";
import { More } from "./admin/More";
import { NewBooking } from "./admin/NewBooking";
import { Schedule } from "./admin/Schedule";
import { Services as AdminServices } from "./admin/Services";
import { Settings } from "./admin/Settings";
import { SheetsConnect } from "./admin/SheetsConnect";
import { Stats } from "./admin/Stats";
import { Today } from "./admin/Today";
import { MasterDay } from "./master/MasterDay";

/**
 * Staff screens: anyone else sees the client's home, without an error (F-A1). The server checks roles itself;
 * this only picks the screen.
 */
function Staff({ role, otherwise, children }: { role: "admin" | "master"; otherwise: ReactNode; children: ReactNode }) {
  const me = useMe();
  if (me.error && !me.data) {
    return (
      <main className="pt-safe">
        <ScreenError error={me.error} onRetry={() => me.refetch()} />
      </main>
    );
  }
  if (!me.data) return <ScreenLoading />;
  const allowed = role === "admin" ? me.data.roles.admin : me.data.roles.masterId !== null;
  return allowed ? children : otherwise;
}

/** `otherwise`: the client's home, for everyone else and for unknown addresses. */
export function StaffRoutes({ otherwise }: { otherwise: ReactNode }) {
  return (
    <Switch>
      <Route path="/admin">
        <Staff role="admin" otherwise={otherwise}>
          <Today />
        </Staff>
      </Route>
      <Route path="/admin/day">
        <Staff role="admin" otherwise={otherwise}>
          <Schedule />
        </Staff>
      </Route>
      <Route path="/admin/booking/:id">
        <Staff role="admin" otherwise={otherwise}>
          <Schedule />
        </Staff>
      </Route>
      <Route path="/admin/new">
        <Staff role="admin" otherwise={otherwise}>
          <NewBooking />
        </Staff>
      </Route>
      <Route path="/admin/more">
        <Staff role="admin" otherwise={otherwise}>
          <More />
        </Staff>
      </Route>
      <Route path="/admin/stats">
        <Staff role="admin" otherwise={otherwise}>
          <Stats />
        </Staff>
      </Route>
      <Route path="/admin/settings">
        <Staff role="admin" otherwise={otherwise}>
          <Settings />
        </Staff>
      </Route>
      <Route path="/admin/settings/:section">
        {({ section }) => (
          <Staff role="admin" otherwise={otherwise}>
            <Settings section={section} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/sheets">
        <Staff role="admin" otherwise={otherwise}>
          <SheetsConnect />
        </Staff>
      </Route>
      <Route path="/admin/services">
        <Staff role="admin" otherwise={otherwise}>
          <AdminServices />
        </Staff>
      </Route>
      <Route path="/admin/masters">
        <Staff role="admin" otherwise={otherwise}>
          <Masters />
        </Staff>
      </Route>
      <Route path="/admin/clients">
        <Staff role="admin" otherwise={otherwise}>
          <Clients />
        </Staff>
      </Route>
      <Route path="/admin/masters/:id">
        {({ id }) => (
          <Staff role="admin" otherwise={otherwise}>
            <MasterCard id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/masters/:id/hours">
        {({ id }) => (
          <Staff role="admin" otherwise={otherwise}>
            <Hours id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/masters/:id/away">
        {({ id }) => (
          <Staff role="admin" otherwise={otherwise}>
            <Away id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/admin/clients/:id">
        {({ id }) => (
          <Staff role="admin" otherwise={otherwise}>
            <ClientCard id={decodeURIComponent(id)} />
          </Staff>
        )}
      </Route>
      <Route path="/master">
        <Staff role="master" otherwise={otherwise}>
          <MasterDay key="day" />
        </Staff>
      </Route>
      <Route path="/master/week">
        <Staff role="master" otherwise={otherwise}>
          <MasterDay key="week" view="week" />
        </Staff>
      </Route>
      <Route>{otherwise}</Route>
    </Switch>
  );
}
