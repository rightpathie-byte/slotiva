/** Finger travel that counts as a swipe between days. */
const MIN_PX = 48;

/** 1 = next (finger goes left), -1 = previous, null = not a clearly horizontal move (yet). */
export function swipeDir(dx: number, dy: number): -1 | 1 | null {
  if (Math.abs(dx) < MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 1 : -1;
}
