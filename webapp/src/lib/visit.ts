// A visit to several masters (decision 113): grouping of its bookings and the parts of a draft. Pure.
import type { BookingDto, Lang, PlanDto, SalonDto, ServiceDto } from "../../../shared/types";
import { utcToLocal } from "../../../src/core/time";
import { mastersFor, totals } from "./booking";
import { dateShort, timeRange } from "./format";

/** One master's part of the visit being booked or moved. */
export interface DraftPart {
  /** Set when an existing visit is moved. */
  bookingId: string | null;
  services: string[];
  /** Master id or "any". */
  master: string;
  startAt: number | null;
}

interface Timed {
  startAt: number;
  endAt: number;
}

/** Bookings of one visit together, in the order of the list. */
export function groupVisits(list: readonly BookingDto[]): BookingDto[][] {
  const out: BookingDto[][] = [];
  for (const b of list) {
    const group = b.groupId ? out.find((g) => g[0]?.groupId === b.groupId) : undefined;
    if (group) group.push(b);
    else out.push([b]);
  }
  return out;
}

export const visitOf = (list: readonly BookingDto[] | undefined, id: string): BookingDto[] => groupVisits(list ?? []).find((g) => g.some((b) => b.id === id)) ?? [];

/** Services → the fewest groups one master can do, in the order chosen. */
export function splitServices(salon: SalonDto, ids: readonly string[]): string[][] {
  const left = [...ids];
  const out: string[][] = [];
  while (left.length > 0) {
    let best = [left[0] as string];
    for (const m of salon.masters) {
      const can = left.filter((id) => m.serviceIds.includes(id));
      if (can.length > best.length) best = can;
    }
    out.push(best);
    for (const id of best) left.splice(left.indexOf(id), 1);
  }
  return out;
}

/** No one master does all of it, but each service has someone. */
export function needsSplit(salon: SalonDto, ids: readonly string[]): boolean {
  return ids.length > 1 && mastersFor(salon, ids).length === 0 && ids.every((id) => mastersFor(salon, [id]).length > 0);
}

/** Time picked by hand for each master: the parts without a time yet. */
export const emptyParts = (salon: SalonDto, ids: readonly string[]): DraftPart[] => splitServices(salon, ids).map((services) => ({ bookingId: null, services, master: "any", startAt: null }));

export const partsOfPlan = (p: PlanDto): DraftPart[] => p.parts.map((x) => ({ bookingId: x.bookingId, services: x.services, master: x.masterId, startAt: x.startAt }));

/** How long a part takes: a booking being moved keeps its length. */
export function partMs(p: DraftPart, services: readonly ServiceDto[], moving: readonly BookingDto[]): number {
  const b = moving.find((x) => x.id === p.bookingId);
  return b ? b.endAt - b.startAt : totals(services.filter((s) => p.services.includes(s.id))).minutes * 60_000;
}

export const meets = (a: Timed, b: Timed): boolean => a.startAt < b.endAt && a.endAt > b.startAt;

export const days = (list: readonly { startAt: number }[], tz: string): string[] => [...new Set(list.map((x) => utcToLocal(x.startAt, tz).date))];

/** The visit on its one day: from the first master to the last. */
export function span(list: readonly Timed[]): Timed {
  return { startAt: Math.min(...list.map((x) => x.startAt)), endAt: Math.max(...list.map((x) => x.endAt)) };
}

/** Only the parts on the visit's first day. */
export function firstDay<V extends Timed>(list: readonly V[], tz: string): V[] {
  const date = days(list, tz)[0];
  return list.filter((x) => utcToLocal(x.startAt, tz).date === date);
}

/** «ср, 16 груд, 11:00–14:00» · «ср, 16 груд · сб, 19 груд». */
export function visitWhen(list: readonly Timed[], tz: string, lang: Lang): string {
  if (list.length === 0) return "";
  if (days(list, tz).length === 1) {
    const { startAt, endAt } = span(list);
    return `${dateShort(startAt, tz, lang)}, ${timeRange(startAt, endAt, tz, lang)}`;
  }
  return [...new Set(list.map((x) => dateShort(x.startAt, tz, lang)))].join(" · ");
}
