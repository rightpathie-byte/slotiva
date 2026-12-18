// The instructions people follow step by step must not name things that no longer exist (stage 14).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(f, "utf8");
const scripts = Object.keys((JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts);

describe.each(["README.md", "docs/OPERATIONS.md"])("DOC-01: %s", (file) => {
  const text = read(file);

  it("every `npm run …` exists, every linked file too", () => {
    for (const m of text.matchAll(/npm run ([\w:-]+)/g)) expect(scripts, m[0]).toContain(m[1]);
    for (const m of text.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) expect(existsSync(join(dirname(file), m[1]!)), m[1]).toBe(true);
  });

  it("every secret it tells to set is known to the Worker", () => {
    const env = read("src/env.ts");
    for (const m of text.matchAll(/secret put (\w+)/g)) expect(env, m[1]).toMatch(new RegExp(`^\\s*${m[1]}\\??:`, "m"));
  });
});

it("DOC-02: every field the README tells to change is in wrangler.jsonc", () => {
  const config = read("wrangler.jsonc");
  for (const key of ["name", "account_id", "CF_ACCOUNT_ID", "database_name", "database_id", "MODE", "BOT_USERNAME", "DEMO_SHEET_ID", "PUBLIC_URL"]) expect(config).toContain(`"${key}":`);
});
