// The cron run counts its own subrequests (free plan: 50 per run — every D1 query or batch and every fetch is one)
// and takes only the work that still fits; the rest waits a minute. From RPath.
import type { PaymentProvider } from "../pay/provider";

/** 50 minus a small margin. */
export const SUBREQUEST_BUDGET = 47;

export interface Counter {
  n: number;
}

export const fits = (counter: Counter, cost: number): boolean => counter.n + cost <= SUBREQUEST_BUDGET;

const RUNS = new Set<PropertyKey>(["first", "all", "run", "raw"]);
type Fn = (...a: unknown[]) => unknown;

function counting<T extends object>(obj: T, counter: Counter, count: (key: PropertyKey) => boolean, wrap: Partial<Record<string, (r: object) => object>> = {}): T {
  return new Proxy(obj, {
    get(target, key) {
      const v = Reflect.get(target, key) as unknown;
      if (typeof v !== "function") return v;
      return (...args: unknown[]) => {
        if (count(key)) counter.n++;
        const r = (v as Fn).apply(target, args);
        const w = typeof key === "string" ? wrap[key] : undefined;
        return w ? w(r as object) : r;
      };
    },
  });
}

export function countingD1(d1: D1Database, counter: Counter): D1Database {
  // A batch needs the real statements, so the wrapped ones give themselves away.
  const raw = new WeakMap<object, object>();
  const statement = (s: object): object => {
    const p = counting(s, counter, (k) => RUNS.has(k), { bind: statement });
    raw.set(p, s);
    return p;
  };
  return new Proxy(d1, {
    get(target, key) {
      if (key === "prepare") return (q: string) => statement(target.prepare(q));
      if (key === "batch")
        return (list: D1PreparedStatement[]) => {
          counter.n++;
          return target.batch(list.map((s) => (raw.get(s) ?? s) as D1PreparedStatement));
        };
      const v = Reflect.get(target, key) as unknown;
      return typeof v === "function" ? (v as Fn).bind(target) : v;
    },
  });
}

export const countingProvider = (p: PaymentProvider, counter: Counter): PaymentProvider => counting(p, counter, () => true);
