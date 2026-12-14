// After a deploy, Telegram's webview may still hold the OLD index.html. Its old /assets/* files are gone:
// with the SPA fallback they came back as index.html (200, text/html) → page without styles / black screen.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const wrangler = readFileSync("wrangler.jsonc", "utf8");
const headers = readFileSync("webapp/public/_headers", "utf8");
const html = readFileSync("webapp/index.html", "utf8");

describe("stale Mini App after a deploy", () => {
  it("a missing asset is a real 404, not index.html (hash routing needs no SPA fallback)", () => {
    expect(wrangler).toMatch(/"not_found_handling":\s*"404-page"/);
    expect(wrangler).not.toMatch(/single-page-application/);
  });

  it("index.html is never cached; hashed assets are cached forever", () => {
    const rule = (path: string) => new RegExp(`^${path.replace(/[/*.]/g, (c) => `\\${c}`)}\\n((?:[ \\t]+.*\\n?)+)`, "m").exec(headers)?.[1] ?? "";
    expect(rule("/")).toMatch(/Cache-Control:\s*no-store/);
    expect(rule("/index.html")).toMatch(/Cache-Control:\s*no-store/);
    expect(rule("/assets/*")).toMatch(/Cache-Control:\s*public, max-age=31536000, immutable/);
  });

  it("index.html reloads once when a script or stylesheet of the build fails to load", () => {
    const guard = html.indexOf("slotiva.reloaded");
    const app = html.indexOf('src="/src/main.tsx"');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(app);
    expect(html).toContain("vite:preloadError");
    // A stale file served as HTML fires no error event: check that styles applied and something was drawn.
    expect(html).toContain('getPropertyValue("--radius-sm")');
  });
});
