// Repository basics on the node:sqlite D1 stand-in. Endpoint-level OV-* tests come with the API (stage 3).
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { rawBatch } from "../src/db/batch";
import { newId } from "../src/core/ids";
import { createBooking, activeBookingCount, busyBookings, getBooking, scheduleBookings, updateBookingStatus, type NewBookingInput } from "../src/db/repos/bookings";
import { materializeCatalog, timeOffFor } from "../src/db/repos/catalog";
import { ensureClientForTg, bumpClientCounters, getClient } from "../src/db/repos/clients";
import { createInvite, redeemInvite } from "../src/db/repos/invites";
import { cancelPendingJobs, jobsForRef } from "../src/db/repos/jobs";
import { addMembership, createTenant, findDemoTenantByOwner, rolesOf, touchTenant } from "../src/db/repos/tenants";
import { timeOff, users } from "../src/db/schema";
import { presetCatalog } from "../src/presets";
import { createTestDb } from "./helpers/d1";

const NOW = Date.UTC(2026, 11, 15, 8);
const H = 3_600_000;

async function setup() {
  const t = createTestDb();
  const tenant = await createTenant(t.db, "ten1", {
    mode: "demo",
    ownerTgId: 111,
    preset: "salon",
    timezone: "Europe/Kyiv",
    defaultLang: "uk",
    now: NOW,
    seed: 1,
    demoDay: "2026-12-15",
  });
  const client = await ensureClientForTg(t.db, tenant.id, { tgId: 111, name: "Олена", phone: null, now: NOW });
  return { t, tenant, client };
}

function booking(over: Partial<NewBookingInput> & { clientId: string }): NewBookingInput {
  return {
    id: newId(),
    locationId: "ten1:loc:main",
    masterId: "ten1:m:oksana",
    startAt: NOW + 24 * H,
    endAt: NOW + 25 * H,
    status: "confirmed",
    source: "telegram",
    totalMinor: 45000,
    prepayMinor: 0,
    paymentMode: "onsite",
    cancelDeadlineAt: NOW + 21 * H,
    holdUntil: null,
    idempotencyKey: newId(),
    ...over,
  };
}

const items = [{ serviceId: "ten1:svc:manicure-classic", nameUk: "Манікюр класичний", nameEn: "Classic manicure", priceMinor: 45000, durationMin: 60 }];
const jobs = [
  { kind: "reminder24" as const, runAt: NOW },
  { kind: "reminder2" as const, runAt: NOW + 22 * H },
];

describe("repositories", () => {
  it("tenants: one demo sandbox per visitor, touch is throttled", async () => {
    const { t, tenant } = await setup();
    expect((await findDemoTenantByOwner(t.db, 111))!.id).toBe(tenant.id);
    const again = await createTenant(t.db, "ten2", { mode: "demo", ownerTgId: 111, preset: "sto", timezone: "Europe/Kyiv", defaultLang: "uk", now: NOW, seed: 2, demoDay: null });
    expect(again.id).toBe(tenant.id);

    t.resetWritten();
    await touchTenant(t.db, tenant.id, NOW + 1000);
    expect(t.written.total).toBe(0);
    await touchTenant(t.db, tenant.id, NOW + 2 * H);
    expect(t.written.total).toBeGreaterThan(0);
  });

  it("memberships", async () => {
    const { t, tenant } = await setup();
    await t.db.insert(users).values({ tgId: 111, firstName: "A", lang: "uk", botBlocked: false, createdAt: NOW });
    await addMembership(t.db, tenant.id, 111, "admin");
    await addMembership(t.db, tenant.id, 111, "master", "ten1:m:oksana");
    expect((await rolesOf(t.db, tenant.id, 111)).sort((a, b) => a.role.localeCompare(b.role))).toEqual([
      { role: "admin", masterId: null },
      { role: "master", masterId: "ten1:m:oksana" },
    ]);
    expect(await rolesOf(t.db, "other", 111)).toEqual([]);
  });

  it("clients: ensureClientForTg is idempotent; counters", async () => {
    const { t, tenant, client } = await setup();
    expect((await ensureClientForTg(t.db, tenant.id, { tgId: 111, name: "X", phone: null, now: NOW })).id).toBe(client.id);
    await bumpClientCounters(t.db, tenant.id, client.id, { noShow: 1 });
    await bumpClientCounters(t.db, tenant.id, client.id, { lateCancel: 1 });
    const c = (await getClient(t.db, tenant.id, client.id))!;
    expect([c.noShowCount, c.lateCancelCount]).toEqual([1, 1]);
    expect(await getClient(t.db, "other", client.id)).toBeNull();
  });

  it("createBooking: created → items and jobs inserted in the same batch", async () => {
    const { t, tenant, client } = await setup();
    const b = booking({ clientId: client.id });
    const r = await createBooking(t.db, tenant.id, b, items, jobs, { now: NOW, bufferMin: 0 });
    expect(r.result).toBe("created");
    const sched = await scheduleBookings(t.db, tenant.id, { from: NOW, to: NOW + 48 * H });
    expect(sched).toHaveLength(1);
    expect(sched[0]!.items).toEqual([{ serviceId: items[0]!.serviceId, nameUk: items[0]!.nameUk, nameEn: items[0]!.nameEn, priceMinor: 45000, durationMin: 60 }]);
    expect(sched[0]!.clientName).toBe("Олена");
    expect(await jobsForRef(t.db, tenant.id, b.id)).toHaveLength(2);
    expect(await activeBookingCount(t.db, tenant.id, client.id, NOW)).toBe(1);
  });

  it("createBooking: same idempotency key → the first booking, no duplicate (E7)", async () => {
    const { t, tenant, client } = await setup();
    const key = "k1";
    const first = await createBooking(t.db, tenant.id, booking({ clientId: client.id, idempotencyKey: key }), items, jobs, { now: NOW, bufferMin: 0 });
    const second = await createBooking(t.db, tenant.id, booking({ clientId: client.id, idempotencyKey: key }), items, jobs, { now: NOW, bufferMin: 0 });
    expect(second.result).toBe("duplicate");
    expect(second.result !== "slot_taken" && first.result !== "slot_taken" && second.booking.id === first.booking.id).toBe(true);
    expect(await scheduleBookings(t.db, tenant.id, { from: NOW, to: NOW + 48 * H })).toHaveLength(1);
  });

  it("createBooking: overlap → slot_taken and nothing written; buffer counts; expired hold does not block", async () => {
    const { t, tenant, client } = await setup();
    await createBooking(t.db, tenant.id, booking({ clientId: client.id }), items, jobs, { now: NOW, bufferMin: 0 });
    t.resetWritten();
    const clash = booking({ clientId: client.id, startAt: NOW + 24.5 * H, endAt: NOW + 25.5 * H });
    expect((await createBooking(t.db, tenant.id, clash, items, jobs, { now: NOW, bufferMin: 0 })).result).toBe("slot_taken");
    expect(t.written.total).toBe(0);
    expect(await jobsForRef(t.db, tenant.id, clash.id)).toEqual([]);

    // Back-to-back: fine without buffer, taken with 15 min buffer.
    const next = () => booking({ clientId: client.id, startAt: NOW + 25 * H, endAt: NOW + 26 * H });
    expect((await createBooking(t.db, tenant.id, next(), items, [], { now: NOW, bufferMin: 15 })).result).toBe("slot_taken");
    expect((await createBooking(t.db, tenant.id, next(), items, [], { now: NOW, bufferMin: 0 })).result).toBe("created");

    // Another master is free at the same time.
    expect((await createBooking(t.db, tenant.id, booking({ clientId: client.id, masterId: "ten1:m:alina" }), items, [], { now: NOW, bufferMin: 0 })).result).toBe("created");

    // An unpaid booking whose hold expired does not block.
    const held = booking({ clientId: client.id, masterId: "ten1:m:maryna", status: "pending_payment", holdUntil: NOW - 1 });
    await t.db.run(
      // inserted directly: its hold is already over
      sql`insert into bookings (id, tenant_id, location_id, client_id, master_id, start_at, end_at, status, source, total_minor, prepay_minor, payment_mode, cancel_deadline_at, hold_until, late_cancel, idempotency_key, version, created_at, updated_at) values (${held.id}, ${tenant.id}, ${held.locationId}, ${client.id}, ${held.masterId}, ${held.startAt}, ${held.endAt}, 'pending_payment', 'telegram', 1, 1, 'full', 0, ${NOW - 1}, 0, ${held.idempotencyKey}, 1, 0, 0)`,
    );
    expect((await createBooking(t.db, tenant.id, booking({ clientId: client.id, masterId: "ten1:m:maryna" }), items, [], { now: NOW, bufferMin: 0 })).result).toBe("created");
    expect((await busyBookings(t.db, tenant.id, ["ten1:m:maryna"], { from: NOW, to: NOW + 48 * H })).length).toBe(2);
  });

  it("a booking in another tenant never blocks or shows", async () => {
    const { t, tenant, client } = await setup();
    await createBooking(t.db, tenant.id, booking({ clientId: client.id }), items, [], { now: NOW, bufferMin: 0 });
    const other = await createTenant(t.db, "ten9", { mode: "demo", ownerTgId: 999, preset: "salon", timezone: "Europe/Kyiv", defaultLang: "uk", now: NOW, seed: 3, demoDay: null });
    const otherClient = await ensureClientForTg(t.db, other.id, { tgId: 999, name: "B", phone: null, now: NOW });
    expect((await createBooking(t.db, other.id, booking({ clientId: otherClient.id }), items, [], { now: NOW, bufferMin: 0 })).result).toBe("created");
    expect(await scheduleBookings(t.db, other.id, { from: NOW, to: NOW + 48 * H })).toHaveLength(1);
  });

  it("updateBookingStatus: optimistic lock (OV-08 at repo level)", async () => {
    const { t, tenant, client } = await setup();
    const r = await createBooking(t.db, tenant.id, booking({ clientId: client.id }), items, jobs, { now: NOW, bufferMin: 0 });
    if (r.result === "slot_taken") throw new Error("unexpected");
    expect(await updateBookingStatus(t.db, tenant.id, r.booking.id, 1, { status: "no_show" }, NOW)).toBe(true);
    expect(await updateBookingStatus(t.db, tenant.id, r.booking.id, 1, { status: "completed" }, NOW)).toBe(false);
    expect((await getBooking(t.db, tenant.id, r.booking.id))!).toMatchObject({ status: "no_show", version: 2 });
    expect(await updateBookingStatus(t.db, "other", r.booking.id, 2, { status: "completed" }, NOW)).toBe(false);

    await cancelPendingJobs(t.db, tenant.id, [r.booking.id]);
    expect((await jobsForRef(t.db, tenant.id, r.booking.id)).map((j) => j.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("invites: one use, not after expiry", async () => {
    const { t, tenant } = await setup();
    const inv = await createInvite(t.db, tenant.id, { role: "master", masterId: "ten1:m:oksana", expiresAt: NOW + H });
    expect(await redeemInvite(t.db, inv.token, NOW + 2 * H)).toBeNull();
    expect((await redeemInvite(t.db, inv.token, NOW))!.tenantId).toBe(tenant.id);
    expect(await redeemInvite(t.db, inv.token, NOW)).toBeNull();
  });

  it("materializeCatalog stays under 100 params per statement and time off reads by window", async () => {
    const { t, tenant } = await setup();
    expect(await materializeCatalog(t.db, tenant.id, presetCatalog("salon", tenant.id))).toBe(true);
    await t.db.insert(timeOff).values({ id: "o1", tenantId: tenant.id, masterId: "ten1:m:oksana", startAt: NOW, endAt: NOW + H, kind: "sick", note: null });
    expect(await timeOffFor(t.db, tenant.id, ["ten1:m:oksana"], { from: NOW + H / 2, to: NOW + 2 * H })).toHaveLength(1);
    expect(await timeOffFor(t.db, tenant.id, ["ten1:m:oksana"], { from: NOW + H, to: NOW + 2 * H })).toHaveLength(0);
    expect(await timeOffFor(t.db, "other", ["ten1:m:oksana"], { from: NOW, to: NOW + 2 * H })).toHaveLength(0);
  });

  it("write counter counts index entries and ignores rolled-back batches", async () => {
    const { t, tenant, client } = await setup();
    t.resetWritten();
    await createBooking(t.db, tenant.id, booking({ clientId: client.id }), items, jobs, { now: NOW, bufferMin: 0 });
    // bookings: 1 row × (1 + 6 indexes: pk, idem, master, client, status, confirmed) = 7; items: 1 × (1 + pk) = 2;
    // jobs: 2 × (1 + pk, kind/ref, status/run) = 8.
    expect(t.written.byTable).toEqual({ bookings: 7, booking_items: 2, scheduled_jobs: 8 });
    expect(t.written.total).toBe(17);

    // A batch that fails is rolled back: nothing counted.
    t.resetWritten();
    await expect(
      rawBatch(t.db, [
        sql`insert into locations (id, tenant_id, name) values ('l1', ${tenant.id}, 'A')`,
        sql`insert into locations (id, tenant_id, name) values ('l2', 'no-such-tenant', 'B')`, // FK violation
      ]),
    ).rejects.toThrow();
    expect(t.written.total).toBe(0);
  });
});
