// Deterministic demo bookings ("other people's" visits, history, reviews) — 06-architecture §5, DM-01, DM-02.
// Nothing here is ever written to D1. Each local day is drawn on its own from (seed, date, preset), so any range gives
// the same visits; `now` only reveals what was drawn: a visit is confirmed until it is over.
import type { BookingSource, BookingStatus, PresetId } from "../../../shared/types";
import { getPreset } from "../../presets";
import type { Preset } from "../../presets/types";
import { presetItemId } from "../ids";
import { uah } from "../money";
import { DAY_MINUTES, hm, HOUR_MS, localDays, localToUtc, MINUTE_MS, type LocalDay } from "../time";
import { clientName, POOL } from "./names";

export interface SyntheticBooking {
  /** "syn_<date>_<n>" — stable for the same (seed, date, preset). */
  id: string;
  masterId: string;
  /** "syn_c_<w|m><n>". */
  clientId: string;
  clientName: string;
  startAt: number;
  endAt: number;
  status: BookingStatus;
  source: BookingSource;
  totalMinor: number;
  /** Shared between requests: read only. */
  services: readonly { readonly id: string; readonly name: { uk: string; en: string }; readonly priceMinor: number; readonly durationMin: number }[];
  review?: { rating: number; createdAt: number };
}

export interface SyntheticRequest {
  preset: PresetId;
  tenantId: string;
  seed: number;
  tz: string;
  /** Local dates, inclusive. */
  fromDate: string;
  toDate: string;
  now: number;
}

export const SYN_CLIENT_PREFIX = "syn_c_";

const STEP = 15;
/** A service this short is a quick job. */
const QUICK_MIN = 15;
/** A free half-day now and then: room for long services. The rest is fuller, so the average stays at ~60%. */
const EMPTY_SPAN = 0.15;
const LOAD_MIN = 0.62;
const LOAD_MAX = 0.82;
/** How often the free time of a span is one window. */
const ONE_WINDOW = 0.9;
/** Past visits: 85% completed, 8% cancelled, 7% no-show. */
const COMPLETED = 0.85;
const CANCELLED = 0.93;
const REVIEWED = 0.3;
const WOMEN_SHARE: Record<PresetId, number> = { salon: 0.95, clinic: 0.85, barbershop: 0.05, sto: 0.25 };

type Rng = () => number;

/** mulberry32: small, fast, good enough for a demo. */
function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const pick = <T>(list: readonly T[], rng: Rng): T => list[Math.floor(rng() * list.length)] as T;

interface PlanMaster {
  key: string;
  services: { key: string; name: { uk: string; en: string }; priceMinor: number; durationMin: number }[];
  /** Per weekday: working time without breaks, minutes from midnight. */
  spans: [number, number][][];
}

const plans = new Map<PresetId, PlanMaster[]>();

/** The preset in the form the generator needs; computed once per Worker instance. */
function planOf(preset: Preset): PlanMaster[] {
  const known = plans.get(preset.id);
  if (known) return known;
  const plan = preset.masters.map((m): PlanMaster => ({
    key: m.key,
    services: preset.services
      .filter((s) => m.services.includes(s.key))
      .map((s) => ({ key: s.key, name: s.name, priceMinor: uah(s.priceUah), durationMin: s.durationMin })),
    spans: Array.from({ length: 7 }, (_, wd) => {
      const day = wd as 0 | 1 | 2 | 3 | 4 | 5 | 6;
      const breaks = (m.breaks[day] ?? []).map(([a, b]) => [hm(a), hm(b)] as const).sort((a, b) => a[0] - b[0]);
      return (m.hours[day] ?? []).flatMap(([a, b]) => {
        const out: [number, number][] = [];
        let from = hm(a);
        const to = hm(b);
        for (const [s, e] of breaks) {
          if (e <= from || s >= to) continue;
          if (s > from) out.push([from, s]);
          from = Math.max(from, e);
        }
        if (from < to) out.push([from, to]);
        return out;
      });
    }),
  }));
  plans.set(preset.id, plan);
  return plan;
}

/** Services for one free span: together about `load` of it. */
function fill(services: PlanMaster["services"], length: number, load: number, rng: Rng): PlanMaster["services"] {
  const out: PlanMaster["services"] = [];
  const fits: PlanMaster["services"] = [];
  let left = Math.round(length * load);
  for (;;) {
    fits.length = 0;
    // A quick job closes a gap once, not over and over: otherwise it would head the salon's «Топ послуг».
    for (const s of services) if (s.durationMin <= left && (s.durationMin > QUICK_MIN || !out.includes(s))) fits.push(s);
    if (fits.length === 0) return out;
    const s = pick(fits, rng);
    out.push(s);
    left -= s.durationMin;
  }
}

/**
 * Splits `free` minutes into `parts` gaps of whole steps; between two visits at least one step: the master's break.
 * What is left usually stays together, as in a real diary: a window someone can book, not crumbs nobody can.
 */
function gaps(free: number, parts: number, rng: Rng): number[] {
  const inner = Math.max(0, parts - 2);
  const rest = free >= inner * STEP ? STEP : 0;
  const steps = Math.floor((free - inner * rest) / STEP);
  const one = Math.floor(rng() * parts);
  if (rng() < ONE_WINDOW) return Array.from({ length: parts }, (_, i) => (i === one ? steps * STEP : 0) + (i > 0 && i < parts - 1 ? rest : 0));
  const cuts = Array.from({ length: parts - 1 }, () => Math.floor(rng() * (steps + 1))).sort((a, b) => a - b);
  return [...cuts, steps].map((c, i) => (c - (cuts[i - 1] ?? 0)) * STEP + (i > 0 && i < parts - 1 ? rest : 0));
}

function statusAt(fate: number, byClient: boolean, startAt: number, endAt: number, now: number): BookingStatus {
  if (fate < COMPLETED) return endAt + HOUR_MS <= now ? "completed" : "confirmed"; // as the auto-status does
  if (startAt > now) return "confirmed";
  if (fate < CANCELLED) return byClient ? "cancelled_client" : "cancelled_salon";
  return endAt <= now ? "no_show" : "confirmed";
}

function ratingOf(r: number): number {
  return r < 0.8 ? 5 : r < 0.96 ? 4 : 3;
}

/** A visit as drawn: everything except what depends on the moment it is looked at. */
interface Drawn {
  id: string;
  masterId: string;
  clientId: string;
  clientName: string;
  startAt: number;
  endAt: number;
  fate: number;
  byClient: boolean;
  source: BookingSource;
  totalMinor: number;
  services: SyntheticBooking["services"];
  /** The client's stars, if they leave a review. */
  stars: number | null;
  reviewAt: number;
}

/**
 * Days already drawn by this Worker instance: several screens in a row need the same ones. Not a state: without it the
 * result is the same, only slower. The oldest go first.
 */
const drawn = new Map<string, readonly Drawn[]>();
/** About two visitors' statistics; a day is ~10 KB. */
const MAX_DRAWN_DAYS = 250;

function drawDay(req: SyntheticRequest, plan: PlanMaster[], day: LocalDay): readonly Drawn[] {
  const key = `${req.tenantId}|${req.seed}|${req.preset}|${req.tz}|${day.date}`;
  const known = drawn.get(key);
  if (known) return known;

  const out: Drawn[] = [];
  const rng = mulberry32(hash(`${req.seed}:${req.preset}:${day.date}`));
  // On the two days a year when the clock changes, every time is converted on its own.
  const plain = day.to - day.from === DAY_MINUTES * MINUTE_MS;
  const women = WOMEN_SHARE[req.preset];
  const seen: boolean[] = [];
  for (const master of plan) {
    const masterId = presetItemId(req.tenantId, "m", master.key);
    for (const [from, to] of master.spans[day.weekday] as [number, number][]) {
      if (rng() < EMPTY_SPAN) continue;
      const chosen = fill(master.services, to - from, LOAD_MIN + rng() * (LOAD_MAX - LOAD_MIN), rng);
      const busy = chosen.reduce((sum, s) => sum + s.durationMin, 0);
      const pauses = gaps(to - from - busy, chosen.length + 1, rng);
      let at = from;
      for (let i = 0; i < chosen.length; i++) {
        const s = chosen[i] as PlanMaster["services"][number];
        at += pauses[i] ?? 0;
        const startAt = plain ? day.from + at * MINUTE_MS : localToUtc(day.date, at, req.tz);
        const endAt = startAt + s.durationMin * MINUTE_MS;
        at += s.durationMin;

        const woman = rng() < women;
        const first = woman ? POOL : 0;
        let no = Math.floor(rng() * POOL);
        while (seen[first + no]) no = (no + 1) % POOL; // nobody comes twice a day
        seen[first + no] = true;
        // The order of the draws is part of the result.
        const fate = rng();
        const byClient = rng() < 0.75;
        const source = rng() < 0.25 ? "phone" : "telegram";
        const reviewed = rng() < REVIEWED;
        const stars = rng();
        const delay = rng();
        out.push({
          id: `syn_${day.date}_${out.length}`,
          masterId,
          clientId: `${SYN_CLIENT_PREFIX}${woman ? "w" : "m"}${no}`,
          clientName: clientName(woman, no),
          startAt,
          endAt,
          fate,
          byClient,
          source,
          totalMinor: s.priceMinor,
          services: [{ id: presetItemId(req.tenantId, "svc", s.key), name: s.name, priceMinor: s.priceMinor, durationMin: s.durationMin }],
          stars: reviewed ? ratingOf(stars) : null,
          reviewAt: endAt + 2 * HOUR_MS + Math.floor(delay * 20 * 60) * MINUTE_MS,
        });
      }
    }
  }

  if (drawn.size >= MAX_DRAWN_DAYS) drawn.delete(drawn.keys().next().value as string);
  drawn.set(key, out);
  return out;
}

/** The visit as it looks at `now`. Always a new object: the drawn one is shared between requests. */
function reveal(d: Drawn, now: number): SyntheticBooking {
  const status = statusAt(d.fate, d.byClient, d.startAt, d.endAt, now);
  const b: SyntheticBooking = {
    id: d.id,
    masterId: d.masterId,
    clientId: d.clientId,
    clientName: d.clientName,
    startAt: d.startAt,
    endAt: d.endAt,
    status,
    source: d.source,
    totalMinor: d.totalMinor,
    services: d.services,
  };
  if (status === "completed" && d.stars !== null && d.reviewAt <= now) b.review = { rating: d.stars, createdAt: d.reviewAt };
  return b;
}

/** Same input → same output. */
export function generateDemoBookings(req: SyntheticRequest): SyntheticBooking[] {
  const plan = planOf(getPreset(req.preset));
  const out: SyntheticBooking[] = [];
  for (const day of localDays(req.fromDate, req.toDate, req.tz)) for (const d of drawDay(req, plan, day)) out.push(reveal(d, req.now));
  return out;
}
