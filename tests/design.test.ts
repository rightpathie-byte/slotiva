// DS-01…03 (08-quality §2.9): tokens only in webapp/src/theme, full token set per theme × mode, readable contrast.
// TX-03: no Cyrillic text in Mini App code outside texts/.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { THEMES } from "../shared/types";

const WEBAPP = "webapp/src";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const code = files(WEBAPP).filter((f) => /\.(tsx?|css)$/.test(f));
const norm = (f: string) => f.replace(/\\/g, "/");
const outside = (dir: string) => (f: string) => !norm(f).startsWith(`${WEBAPP}/${dir}/`);
/** Comments may mention texts and colors; only code counts. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

// ---------- tokens.css parsing ----------

const css = readFileSync(`${WEBAPP}/theme/tokens.css`, "utf8");

/** All declarations that apply to theme × mode, in cascade order (later wins). */
function tokens(theme: string, mode: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const block of stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (block[1] ?? "").split(",").map((s) => s.trim());
    const applies = selectors.some((sel) => {
      const t = /data-theme="(\w+)"/.exec(sel)?.[1];
      const m = /data-mode="(\w+)"/.exec(sel)?.[1];
      return sel.startsWith(":root") && (!t || t === theme) && (!m || m === mode);
    });
    if (!applies) continue;
    for (const d of (block[2] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(d[1]!, d[2]!.trim());
  }
  return out;
}

function resolve(map: Map<string, string>, value: string, depth = 0): string {
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (!ref || depth > 5) return value;
  return resolve(map, map.get(ref[1]!) ?? value, depth + 1);
}

function hex(map: Map<string, string>, name: string): string {
  const v = resolve(map, map.get(name) ?? "");
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${name} is not a #rrggbb color: ${v}`);
  return v;
}

function luminance(h: string): number {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

const REQUIRED = [
  "--bg", "--surface", "--surface-soft", "--tint", "--tint-strong", "--text", "--text-muted", "--border", "--accent", "--on-accent", "--tint-accent",
  "--ok-bg", "--ok-text", "--wait-bg", "--wait-text", "--err-bg", "--err-text", "--now-line", "--overlay", "--cover-dim",
  "--av1-bg", "--av1-text", "--av2-bg", "--av2-text", "--av3-bg", "--av3-text", "--av4-bg", "--av4-text",
  "--font", "--radius-sm", "--radius-md", "--radius-lg", "--radius-xl",
];

/** Text-on-background pairs people must read: ≥ 4.5:1; bars and other marks (WCAG non-text) ≥ 3:1. */
const PAIRS: [string, string, number?][] = [
  ["--text", "--bg"],
  ["--text", "--surface"],
  ["--text", "--surface-soft"],
  ["--text", "--tint"],
  ["--text-muted", "--bg"],
  ["--text-muted", "--surface"],
  ["--text-muted", "--surface-soft"],
  ["--accent", "--surface"],
  ["--accent", "--surface-soft"],
  ["--accent", "--bg"],
  ["--on-accent", "--accent"],
  ["--tint-accent", "--tint"],
  ["--ok-text", "--ok-bg"],
  ["--wait-text", "--wait-bg"],
  ["--err-text", "--err-bg"],
  ["--err-text", "--surface"],
  ["--av1-text", "--av1-bg"],
  ["--av2-text", "--av2-bg"],
  ["--av3-text", "--av3-bg"],
  ["--av4-text", "--av4-bg"],
];

describe("design system", () => {
  it("DS-01: no hex colors (and no emoji) in Mini App code outside theme/", () => {
    for (const f of code.filter(outside("theme"))) {
      const src = stripComments(readFileSync(f, "utf8"));
      expect(src.match(/#[0-9a-f]{3,8}\b/gi) ?? [], f).toEqual([]);
      expect(src.match(/\p{Extended_Pictographic}/gu) ?? [], f).toEqual([]);
    }
  });

  for (const theme of THEMES) {
    for (const mode of ["light", "dark"]) {
      it(`DS-02: ${theme} · ${mode} defines the full token set`, () => {
        const map = tokens(theme, mode);
        expect(REQUIRED.filter((k) => !map.has(k))).toEqual([]);
      });

      it(`DS-03: ${theme} · ${mode} key pairs have contrast ≥ 4.5:1 (marks ≥ 3:1)`, () => {
        const map = tokens(theme, mode);
        const low = PAIRS.map(([fg, bg, min = 4.5]) => ({ pair: `${fg} on ${bg}`, min, ratio: contrast(hex(map, fg), hex(map, bg)) })).filter((p) => p.ratio < p.min);
        expect(low).toEqual([]);
      });
    }
  }

  it("TX-03: no Cyrillic text in Mini App code outside texts/", () => {
    for (const f of code.filter(outside("texts"))) {
      const src = stripComments(readFileSync(f, "utf8"));
      expect(src.match(/[А-Яа-яІіЇїЄєҐґ][^"'`<>{}\n]*/g) ?? [], f).toEqual([]);
    }
  });
});

describe("DS-06: what a client downloads", () => {
  const imports = (f: string) =>
    [...readFileSync(f, "utf8").matchAll(/^(?:import|export) (?!type\b)([^;]*?)from "([^"]+)";|import\("([^"]+)"\)/gm)].map((m) => ({ names: m[1] ?? "", from: m[2] ?? m[3] ?? "" }));

  it("no zod in the Mini App: values come from shared/constants", () => {
    const shared = files("src/core").filter((f) => /(time|slots|format|plural|phone|pricing)\.ts$/.test(f));
    for (const f of [...code.filter((x) => !x.endsWith(".css")), ...shared])
      for (const i of imports(f)) if (/shared\/types$|^zod/.test(i.from)) expect(i.names.replace(/type \w+,?|[{}\s]/g, ""), norm(f)).toBe("");
  });

  it("the salon's screens are reached only through StaffRoutes", () => {
    const rest = code.filter((f) => !f.endsWith(".css") && !/screens\/(admin|master|StaffRoutes)/.test(norm(f)));
    for (const f of rest) for (const i of imports(f)) expect(i.from, norm(f)).not.toMatch(/admin\/|master\/|screens\/admin|screens\/master/);
  });

  it("the main file has only the first client screens; the others come through ClientRoutes", () => {
    const rest = code.filter((f) => !f.endsWith(".css") && !/screens\/(client|ClientRoutes)/.test(norm(f)));
    const direct = rest.flatMap((f) => imports(f).map((i) => i.from)).filter((x) => /screens\/client\/|^\.\/client\//.test(x));
    expect(direct.sort()).toEqual(["./screens/client/Home", "./screens/client/Onboarding"]);
    for (const f of ["Home", "Onboarding"])
      for (const i of imports(`webapp/src/screens/client/${f}.tsx`)) expect(i.from, f).not.toMatch(/^\.\//);
  });

  it("two files loaded ahead at once: the guard stays off until both are done", async () => {
    // By a variable path: the tests are type-checked without the browser types this file needs.
    const path = "../webapp/src/lib/warmUp";
    const { warmUp } = (await import(path)) as { warmUp: (load: () => Promise<unknown>) => Promise<void> };
    const w: { slotivaWarming?: number } = {};
    vi.stubGlobal("window", w);
    vi.stubGlobal("navigator", { onLine: true });
    let finish = () => {};
    const slow = warmUp(() => new Promise<void>((ok) => (finish = ok)));
    await warmUp(() => Promise.reject(new Error("offline")));
    expect(w.slotivaWarming).toBe(1);
    finish();
    await slow;
    expect(w.slotivaWarming).toBe(0);
    vi.unstubAllGlobals();
  });

  it("the stale-build guard: a failed background load never reloads the page, a really needed file does", () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(readFileSync("webapp/index.html", "utf8"))![1]!;
    const reloads = (warming: boolean, type: string, target?: object) => {
      const on: Record<string, (e: unknown) => void> = {};
      let n = 0;
      const store = new Map<string, string>();
      new Function("window", "addEventListener", "location", "sessionStorage", script)(
        { slotivaWarming: warming },
        (t: string, f: (e: unknown) => void) => (on[t] = f),
        { pathname: "/", hash: "", replace: () => n++ },
        { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
      );
      on[type]!({ target });
      return n;
    };
    const hint = { tagName: "LINK", rel: "modulepreload", href: "https://x/assets/StaffRoutes-1.js" };
    expect(reloads(false, "error", hint)).toBe(0); // its error event comes after the warming has ended
    expect(reloads(true, "vite:preloadError")).toBe(0);
    expect(reloads(false, "vite:preloadError")).toBe(1);
    expect(reloads(false, "error", { tagName: "SCRIPT", src: "https://x/assets/index-1.js" })).toBe(1);
    expect(reloads(false, "error", { tagName: "LINK", rel: "stylesheet", href: "https://x/assets/index-1.css" })).toBe(1);
  });
});

describe("DS-07: states of every screen (05-design §8)", () => {
  const screens = code.filter((f) => /\/screens\/(client|admin|master)\//.test(norm(f)) && f.endsWith(".tsx"));

  it("a screen that shows a skeleton also has words for a failed load: never an endless skeleton", () => {
    // Go is a transit screen: on a failure it leaves for the home screen with a toast.
    const bad = screens.filter((f) => !norm(f).endsWith("/Go.tsx") && /<(Slots)?Skeleton/.test(readFileSync(f, "utf8")) && !readFileSync(f, "utf8").includes("<ScreenError"));
    expect(bad.map(norm)).toEqual([]);
  });
});

describe("DS-08: prefers-reduced-motion leaves only short fades (05-design §9)", () => {
  it("motion follows the phone's setting everywhere, and scrolling is smooth only through lib/motion", () => {
    expect(readFileSync(`${WEBAPP}/App.tsx`, "utf8")).toContain('<MotionConfig reducedMotion="user">');
    const bad = code.filter((f) => !norm(f).endsWith("lib/motion.ts") && /behavior:\s*"smooth"/.test(stripComments(readFileSync(f, "utf8"))));
    expect(bad.map(norm)).toEqual([]);
  });

  it("CSS: nothing moves, shakes or shimmers", () => {
    const index = stripComments(readFileSync(`${WEBAPP}/index.css`, "utf8"));
    const reduced = index.slice(index.indexOf("@media (prefers-reduced-motion: reduce)"));
    for (const part of [".skeleton", ".shake", ".pressable", "transition-property"]) expect(reduced).toContain(part);
  });
});
