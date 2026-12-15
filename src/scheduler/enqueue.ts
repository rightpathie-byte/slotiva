// Plans the export of a booking after any change of it (A-10). Never throws: the booking matters more than the row.
import { logError } from "../core/log";
import type { Db } from "../db/client";
import { planJobNow } from "../db/repos/jobs";
import type { Tenant } from "../db/schema";
import type { Env } from "../env";
import { serviceAccount } from "../integrations/sheets";

/** Where the salon's bookings are exported; null = nowhere. Demo: one spreadsheet for all sandboxes (decision 34). */
export function sheetOf(env: Pick<Env, "DEMO_SHEET_ID">, tenant: Pick<Tenant, "mode" | "sheetsId">): string | null {
  return (tenant.mode === "demo" ? env.DEMO_SHEET_ID : tenant.sheetsId) || null;
}

export async function queueSheetSync(deps: { env: Env; db: Db; tenant: Tenant; now: number }, bookingIds: readonly string[]): Promise<void> {
  if (!sheetOf(deps.env, deps.tenant) || !serviceAccount(deps.env)) return;
  for (const id of bookingIds) {
    if (id.startsWith("syn_")) continue; // a made-up visit of the demo schedule
    try {
      await planJobNow(deps.db, deps.tenant.id, "sheets_sync", id, deps.now);
    } catch (e) {
      logError("api", e, { kind: "queue sheets_sync" });
    }
  }
}
