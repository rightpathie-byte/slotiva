import type { WeekPlan } from "./types";

type Day = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** The same ranges on several weekdays (0 = Monday): on([0, 1, 2], ["10:00", "19:00"]). */
export function on(days: readonly Day[], ...ranges: [string, string][]): WeekPlan {
  const plan: WeekPlan = {};
  for (const d of days) plan[d] = ranges.map((r) => [r[0], r[1]]);
  return plan;
}

/** Merges plans; later plans win for the same weekday. */
export function plan(...parts: WeekPlan[]): WeekPlan {
  return Object.assign({}, ...parts) as WeekPlan;
}

export const MON_FRI: Day[] = [0, 1, 2, 3, 4];
export const MON_SAT: Day[] = [0, 1, 2, 3, 4, 5];
