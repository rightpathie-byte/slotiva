// DS-01…03 (08-quality §2.9): tokens only in webapp/src/theme, full token set per theme × mode, readable contrast.
// TX-03: no Cyrillic text in Mini App code outside texts/.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
  "--bg", "--surface", "--surface-soft", "--text", "--text-muted", "--border", "--border-dashed", "--accent", "--accent-strong",
  "--on-accent", "--soft-text", "--cta-bg", "--cta-text", "--cover", "--cover-text", "--star", "--shadow-color", "--accent-glow",
  "--ok-bg", "--ok-text", "--wait-bg", "--wait-text", "--err-bg", "--err-text", "--now-line", "--overlay", "--cover-chip",
  "--av1-bg", "--av1-text", "--av2-bg", "--av2-text", "--av3-bg", "--av3-text", "--av4-bg", "--av4-text",
  "--font-serif", "--font-sans", "--display-size", "--display-line", "--title-size", "--title-line",
  "--ticket-bg", "--ticket-text", "--ticket-action", "--ticket-dash", "--radius-sm", "--radius-md", "--radius-lg", "--radius-xl",
];

/** Text-on-background pairs people must read: ≥ 4.5:1; large bold text (title 20 px+, WCAG "large") ≥ 3:1. */
const PAIRS: [string, string, number?][] = [
  ["--text", "--bg"],
  ["--text", "--surface"],
  ["--text-muted", "--bg"],
  ["--text-muted", "--surface"],
  ["--accent", "--surface"],
  ["--on-accent", "--accent"],
  ["--cta-text", "--cta-bg"],
  ["--soft-text", "--surface-soft"],
  ["--cover-text", "--cover", 3], // salon name on the cover placeholder, t-title bold
  ["--ok-text", "--ok-bg"],
  ["--wait-text", "--wait-bg"],
  ["--err-text", "--err-bg"],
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

      it(`DS-03: ${theme} · ${mode} key pairs have contrast ≥ 4.5:1 (large text ≥ 3:1)`, () => {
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
