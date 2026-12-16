// The demo day starts at 04:00 (04-flows F-D3): somebody paying for a visit at 23:58 does not lose it at midnight.
import { HOUR_MS, localDate } from "../time";

export const DEMO_DAY_START_H = 4;

export const demoDayOf = (now: number, tz: string): string => localDate(now - DEMO_DAY_START_H * HOUR_MS, tz);
