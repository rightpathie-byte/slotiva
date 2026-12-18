// After a deploy, Telegram's webview may still hold the OLD index.html. Its old /assets/* files are gone:
// with the SPA fallback they came back as index.html (200, text/html) → page without styles / black screen.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const wrangler = readFileSync("wrangler.jsonc", "utf8");
const headers = readFileSync("webapp/public/_headers", "utf8");
const html = readFileSync("webapp/index.html", "utf8");

/** The indented header lines under a path in _headers. */
const rule = (path: string) => new RegExp(`^${path.replace(/[/*.]/g, (c) => `\\${c}`)}\\r?\\n((?:[ \\t]+.*\\n?)+)`, "m").exec(headers)?.[1] ?? "";

describe("stale Mini App after a deploy", () => {
  it("a missing asset is a real 404, not index.html (hash routing needs no SPA fallback)", () => {
    expect(wrangler).toMatch(/"not_found_handling":\s*"404-page"/);
    expect(wrangler).not.toMatch(/single-page-application/);
  });

  it("index.html is never cached; hashed assets are cached forever", () => {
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

describe("SC-01: security headers of the Mini App (08-quality §3.5)", () => {
  const csp = (path: string) =>
    Object.fromEntries(
      (/Content-Security-Policy:\s*(.+)/.exec(rule(path))?.[1] ?? "")
        .trim()
        .split(/;\s*/)
        .map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
    ) as Record<string, string[]>;

  it("both addresses of the page have the same policy: nothing is allowed that is not listed", () => {
    expect(csp("/")).toEqual(csp("/index.html"));
    expect(csp("/")["default-src"]).toEqual(["'none'"]);
    expect(csp("/")["connect-src"]).toEqual(["'self'"]);
    expect(csp("/")["img-src"]).toEqual(["'self'", "data:"]);
    expect(csp("/")["base-uri"]).toEqual(["'none'"]);
    expect(rule("/*")).toMatch(/X-Content-Type-Options:\s*nosniff/);
  });

  it("only Telegram Web may show the app in a frame", () => {
    expect(csp("/")["frame-ancestors"]).toEqual(["https://web.telegram.org"]);
  });

  it("scripts: our files, Telegram's and the inline guard by its hash — the hash is of the guard as it is now", () => {
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!.replace(/\r\n/g, "\n")); // the browser hashes LF
    expect(inline).toHaveLength(1);
    const hash = createHash("sha256").update(inline[0]!).digest("base64");
    expect(csp("/")["script-src"]).toEqual(["'self'", "https://telegram.org", `'sha256-${hash}'`]);
    expect(html).not.toMatch(/<[^>]+\son\w+=/); // inline handlers would be blocked
  });
});
