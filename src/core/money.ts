// Money is always integer kopiyky (CLAUDE.md). 1 грн = 100 коп.

export const MINOR_PER_UAH = 100;

/** Whole hryvnias → kopiyky. */
export function uah(amount: number): number {
  if (!Number.isInteger(amount)) throw new Error(`uah() takes whole hryvnias, got ${amount}`);
  return amount * MINOR_PER_UAH;
}

/** Rounds kopiyky UP to a whole hryvnia (19 501 → 19 600). */
export function ceilToUah(minor: number): number {
  return Math.ceil(minor / MINOR_PER_UAH) * MINOR_PER_UAH;
}

/** Kopiyky → hryvnias as a number, for display code only. */
export function toUah(minor: number): number {
  return minor / MINOR_PER_UAH;
}
