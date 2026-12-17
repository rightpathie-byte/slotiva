// Manual approval, and the salon has not answered by the start of the visit (JB-11, decision 122): the booking is
// released as if the salon had declined it — the money goes back, the client and the admins are told.
import { parseSettings } from "../../../shared/types";
import { salonCancel } from "../../api/admin/actions";
import { ApiError } from "../../api/errors";
import { notify } from "../../bot/notify";
import { dataSourceFor } from "../../data/source";
import { unansweredVisits, visitBookings } from "../../db/repos/bookings";
import { getTenant } from "../../db/repos/tenants";
import { settleCancelled, tell, type PayDeps } from "../../pay/reconcile";
import { fits, type Counter } from "../budget";
import { queueSheetSync } from "../enqueue";
import { PAYMENT_COST } from "./payments";

/** Telegram messages of one visit: the client and the admins. */
const MESSAGES = 4;

export async function runUnanswered(deps: PayDeps, counter: Counter): Promise<void> {
  const { env, db, now } = deps;
  if (!fits(counter, PAYMENT_COST)) return;
  // One visit per run: the next one a minute later.
  for (const b of await unansweredVisits(db, now, 1)) {
    const tenant = await getTenant(db, b.tenantId);
    if (!tenant) continue;
    const source = dataSourceFor(db, tenant, now);
    let res: Awaited<ReturnType<typeof salonCancel>>;
    try {
      res = await salonCancel({ db, tenant, settings: parseSettings(tenant.settings), source, now }, b.id, b.version, { declined: true });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      continue; // answered this very moment
    }
    if (!res.booking) continue;
    counter.n += MESSAGES;
    await queueSheetSync({ env, db, tenant, now }, (await visitBookings(db, tenant.id, b)).map((x) => x.id));
    await tell(deps, tenant.id, await settleCancelled(deps, tenant.id, b));
    await notify({ env, db, tenant, source }, { kind: "unanswered", booking: res.booking, refundMinor: res.refundMinor }, { tgId: 0, as: "client" });
  }
}
