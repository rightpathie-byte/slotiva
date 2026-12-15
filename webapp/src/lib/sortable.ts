// Pure logic of dragging a row in a list (SortableList).

/** Where a row dragged from `from` by `dy` pixels lands: it takes a neighbour's place past the neighbour's middle. */
export function dropIndex(heights: readonly number[], from: number, dy: number): number {
  const step = dy > 0 ? 1 : -1;
  let to = from;
  let passed = 0;
  for (let i = from + step; i >= 0 && i < heights.length; i += step) {
    const h = heights[i]!;
    if (Math.abs(dy) <= passed + h / 2) break;
    passed += h;
    to = i;
  }
  return to;
}

export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
