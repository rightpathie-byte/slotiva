// GET /ics/:bookingId?t=<hmac>&l=uk|en — "Add to calendar" file. No initData: the phone's browser opens it,
// access is proven by the HMAC of the id (LINK_SECRET). Anything wrong → 404 (AC-08), without saying what.
import type { Context } from "hono";
import { localAddress } from "../core/format";
import { buildIcs, verifyIcsToken } from "../core/ics";
import { dataSourceFor } from "../data/source";
import { masterNameOf } from "../data/types";
import { getDb } from "../db/client";
import { bookingItemsFor, findBookingForIcs, visitBookings } from "../db/repos/bookings";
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
  const visit = (await visitBookings(db, tenant.id, booking)).filter((b) => !NO_CALENDAR.has(b.status));
  const [items, catalog] = await Promise.all([
    bookingItemsFor(
      db,
      tenant.id,
      visit.map((b) => b.id),
    ),
    dataSourceFor(db, tenant, clock.now()).catalog(tenant),
  ]);
  const ics = buildIcs(
    ...visit.map((b) => ({
      uid: b.id,
      startAt: b.startAt,
      endAt: b.endAt,
      stamp: clock.now(),
      summary: `${(items.get(b.id) ?? []).map((i) => (lang === "en" ? i.nameEn : i.nameUk)).join(", ")} — ${tenant.name}`,
      location: localAddress(tenant, lang),
      description: masterNameOf(catalog, b.masterId) || null,
    })),
  );
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="booking.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
