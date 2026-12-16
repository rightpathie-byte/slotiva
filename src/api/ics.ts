// GET /ics/:bookingId?t=<hmac>&l=uk|en — "Add to calendar" file. No initData: the phone's browser opens it,
// access is proven by the HMAC of the id (LINK_SECRET). Anything wrong → 404 (AC-08), without saying what.
import type { Context } from "hono";
import { localAddress } from "../core/format";
import { buildIcs, verifyIcsToken } from "../core/ics";
import { dataSourceFor } from "../data/source";
import { masterNameOf } from "../data/types";
import { getDb } from "../db/client";
import { bookingItemsFor, findBookingForIcs } from "../db/repos/bookings";
import { getTenant } from "../db/repos/tenants";
import type { Env } from "../env";
import { clock } from "./context";
import { errorResponse } from "./errors";

const NO_CALENDAR = new Set(["cancelled_client", "cancelled_salon", "expired"]);

export async function icsHandler(c: Context<{ Bindings: Env }>): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const token = c.req.query("t") ?? "";
  const lang = c.req.query("l") === "en" ? "en" : "uk";
  const secret = c.env.LINK_SECRET;
  if (!secret || !id || !token || !(await verifyIcsToken(secret, id, token))) return errorResponse("NOT_FOUND");

  const db = getDb(c.env.DB);
  const booking = await findBookingForIcs(db, id);
  if (!booking || NO_CALENDAR.has(booking.status)) return errorResponse("NOT_FOUND");
  const tenant = await getTenant(db, booking.tenantId);
  if (!tenant) return errorResponse("NOT_FOUND");
  const [items, catalog] = await Promise.all([bookingItemsFor(db, tenant.id, [booking.id]), dataSourceFor(db, tenant, clock.now()).catalog(tenant)]);

  const services = (items.get(booking.id) ?? []).map((i) => (lang === "en" ? i.nameEn : i.nameUk));
  const master = masterNameOf(catalog, booking.masterId) || null;
  const ics = buildIcs({
    uid: booking.id,
    startAt: booking.startAt,
    endAt: booking.endAt,
    stamp: clock.now(),
    summary: `${services.join(", ")} — ${tenant.name}`,
    location: localAddress(tenant, lang),
    description: master,
  });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="booking.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
