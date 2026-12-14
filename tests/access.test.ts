// Access and isolation (08-quality §2.7). Stage 2: AC-10 — every repository function is scoped by tenantId.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPOS = join(__dirname, "../src/db/repos");

/**
 * Functions that FIND the tenant of a request, so they cannot take one. Keep this list short and explained.
 */
const TENANT_RESOLVERS = new Set([
  "findDemoTenantByOwner", // demo: the visitor's sandbox is looked up by their Telegram id
  "findProductionTenant", // production: the single salon
  "redeemInvite", // the invite token itself carries the tenant
]);

/** Tables without tenant_id, reached only through a parent of the tenant (06-architecture §6.1). */
const TENANT_TABLES = [
  "tenants",
  "memberships",
  "clients",
  "locations",
  "serviceCategories",
  "services",
  "masters",
  "workingHours",
  "breaks",
  "timeOff",
  "bookings",
  "payments",
  "reviews",
  "scheduledJobs",
  "invites",
  "demoOverrides",
];

interface ExportedFn {
  file: string;
  name: string;
  params: string[];
  body: string;
}

function exportedFunctions(): ExportedFn[] {
  const out: ExportedFn[] = [];
  for (const file of readdirSync(REPOS).filter((f) => f.endsWith(".ts"))) {
    const src = readFileSync(join(REPOS, file), "utf8");
    // Each exported function runs until the next top-level `export`.
    for (const chunk of src.split(/\n(?=export )/)) {
      const m = /^export (?:async )?function (\w+)(?:<[^>]*>)?\(([\s\S]*?)\)\s*(?::[^{]*)?\{/.exec(chunk);
      if (!m) continue;
      const params = m[2]!
        .split(/,(?![^{<(]*[}>)])/)
        .map((p) => p.trim().split(/[:=?]/)[0]!.trim())
        .filter(Boolean);
      out.push({ file, name: m[1]!, params, body: chunk.slice(m[0].length) });
    }
  }
  return out;
}

describe("AC-10: repositories require tenantId", () => {
  const fns = exportedFunctions();

  it("finds the repository functions", () => {
    expect(fns.length).toBeGreaterThan(20);
    expect(new Set(fns.map((f) => f.file))).toEqual(new Set(["bookings.ts", "catalog.ts", "clients.ts", "invites.ts", "jobs.ts", "tenants.ts"]));
  });

  it("every function takes (db, tenantId, …) — except the listed tenant resolvers", () => {
    // SQL builders without db (pieces of a caller's batch) take tenantId first.
    const scoped = (f: ExportedFn) => (f.params[0] === "db" && f.params[1] === "tenantId") || (f.params[0] === "tenantId" && !f.params.includes("db"));
    const bad = fns.filter((f) => !TENANT_RESOLVERS.has(f.name) && !scoped(f)).map((f) => `${f.file}: ${f.name}(${f.params.join(", ")})`);
    expect(bad).toEqual([]);
  });

  it("every function that touches a tenant table filters or writes by tenant", () => {
    const bad = fns
      .filter((f) => !TENANT_RESOLVERS.has(f.name))
      .filter((f) => TENANT_TABLES.some((t) => new RegExp(`\\b${t}\\b`).test(f.body)) || /\b(from|into|update)\s+\w+/i.test(f.body))
      .filter((f) => !/\btenantId\b|tenant_id/.test(f.body))
      .map((f) => `${f.file}: ${f.name}`);
    expect(bad).toEqual([]);
  });

  it("no raw SQL in repositories reads a tenant table without tenant_id", () => {
    const offenders: string[] = [];
    for (const f of fns) {
      for (const m of f.body.matchAll(/sql`([\s\S]*?)`/g)) {
        const text = m[1]!;
        const touches = /\b(from|into|update)\s+(bookings|clients|services|masters|tenants|scheduled_jobs|time_off|working_hours|breaks|locations|service_categories)\b/i.test(text);
        if (touches && !/tenant_id|\bid = \$\{tenantId\}/.test(text)) offenders.push(`${f.file}: ${f.name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
