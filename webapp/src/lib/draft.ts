// Booking draft (E8): what the client has chosen so far and on which step they are.
// Kept in localStorage (instant) and Telegram CloudStorage (survives a cleared WebView); lives 30 minutes.
import { useSyncExternalStore } from "react";
import { isRestorable } from "./launch";
import { cloudGet, cloudSet } from "./telegram";
import type { DraftPart } from "./visit";

export interface Draft {
  services: string[];
  /** Master id or "any". */
  master: string;
  /** Selected local day "YYYY-MM-DD". */
  date: string | null;
  /** Selected slot (UTC ms). */
  startAt: number | null;
  /** Route of the step the client is on, e.g. "/book/time". */
  step: string | null;
  /** Reschedule mode: the booking being moved. */
  reschedule: string | null;
  /** A visit to several masters (decision 113): each master's services and time. */
  parts: DraftPart[] | null;
  /** The part whose time is being picked on S-TIME: `master`, `date` and `startAt` above are about it. */
  part: number | null;
  /** The whole visit is being moved: the id of one of its bookings. */
  visit: string | null;
  /** Category tab to open first on S-SERVICES (tap on a home tile). */
  focusCategory: string | null;
  /** Name typed on S-CONTACT / S-CONFIRM (null = take it from /me). */
  name: string | null;
  updatedAt: number;
}

const KEY = "slotiva.draft";
/** CloudStorage keys allow only A-Z, a-z, 0-9, _ and -. */
const CLOUD_KEY = "slotiva_draft";
export const DRAFT_TTL_MS = 30 * 60_000;

const empty = (): Draft => ({ services: [], master: "any", date: null, startAt: null, step: null, reschedule: null, parts: null, part: null, visit: null, focusCategory: null, name: null, updatedAt: 0 });

function parse(raw: string | null, now: number): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    if (!Array.isArray(d.services) || typeof d.updatedAt !== "number") return null;
    if (now - d.updatedAt > DRAFT_TTL_MS) return null;
    return { ...empty(), ...d };
  } catch {
    return null;
  }
}

function readLocal(): Draft | null {
  try {
    return parse(localStorage.getItem(KEY), Date.now());
  } catch {
    return null;
  }
}

let state: Draft = readLocal() ?? empty();
const listeners = new Set<() => void>();

function persist(): void {
  const raw = state.updatedAt ? JSON.stringify(state) : null;
  try {
    if (raw) localStorage.setItem(KEY, raw);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  cloudSet(CLOUD_KEY, raw);
}

export function getDraft(): Draft {
  return state;
}

export function updateDraft(patch: Partial<Draft>): void {
  state = { ...state, ...patch, updatedAt: Date.now() };
  persist();
  listeners.forEach((l) => l());
}

/** S-TIME for one part of the visit. */
export function openPart(index: number): void {
  const p = state.parts?.[index];
  if (p) updateDraft({ part: index, master: p.master, startAt: p.startAt, date: null });
}

/** Back from S-TIME: with the new time, or without it. True — every part has its time now. */
export function closePart(save: boolean): boolean {
  const parts = (state.parts ?? []).map((p, i) => (save && i === state.part ? { ...p, master: state.master, startAt: state.startAt } : p));
  updateDraft({ parts, part: null, master: "any", date: null, startAt: parts.find((p) => p.startAt !== null)?.startAt ?? null });
  return parts.every((p) => p.startAt !== null);
}

export function resetDraft(patch: Partial<Draft> = {}): void {
  state = { ...empty(), ...patch, updatedAt: Object.keys(patch).length ? Date.now() : 0 };
  persist();
  listeners.forEach((l) => l());
}

/** Fresh draft with chosen services and a step to return to, or null. Falls back to CloudStorage when localStorage has none. */
export async function restorableDraft(): Promise<Draft | null> {
  const local = readLocal();
  if (local && isRestorable(local)) return local;
  const cloud = parse(await cloudGet(CLOUD_KEY), Date.now());
  if (cloud && isRestorable(cloud)) {
    state = cloud;
    persist();
    listeners.forEach((l) => l());
    return cloud;
  }
  return null;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useDraft(): Draft {
  return useSyncExternalStore(subscribe, getDraft);
}
