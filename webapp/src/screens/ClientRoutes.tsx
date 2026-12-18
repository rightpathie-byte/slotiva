// The client's screens after the first one (Home and the onboarding stay in the main file), loaded as one file (App.tsx).
import type { ReactNode } from "react";
import { Route, Switch } from "wouter";
import { Confirm } from "./client/Confirm";
import { Contact } from "./client/Contact";
import { Go } from "./client/Go";
import { MyBookings } from "./client/MyBookings";
import { Parts } from "./client/Parts";
import { PayWait } from "./client/PayWait";
import { Profile } from "./client/Profile";
import { Review } from "./client/Review";
import { Services } from "./client/Services";
import { Success } from "./client/Success";
import { Time } from "./client/Time";

/** `otherwise`: home, for an unknown address (an old link). */
export function ClientRoutes({ otherwise }: { otherwise: ReactNode }) {
  return (
    <Switch>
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
      <Route>{otherwise}</Route>
    </Switch>
  );
}
