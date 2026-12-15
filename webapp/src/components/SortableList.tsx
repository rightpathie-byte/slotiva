// A list reordered by dragging the handle (F-A5 «перетягування для порядку»). Only the handle drags, so the page
// still scrolls under a finger. The new order is reported once, when the row is dropped.
// Written by hand: motion's Reorder moved the row under a finger but did not change the order on phones.
import { GripVertical } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { dropIndex, moveTo } from "../lib/sortable";
import { haptic } from "../lib/telegram";

interface Props<T> {
  items: readonly T[];
  handleLabel: string;
  onOrder: (ids: string[]) => void;
  children: (item: T) => ReactNode;
}

interface Drag {
  pointerId: number;
  from: number;
  to: number;
  /** Page coordinates, so scrolling meanwhile does not shift the row. */
  startY: number;
  dy: number;
  heights: number[];
}

export function SortableList<T extends { id: string }>({ items, handleLabel, onOrder, children }: Props<T>) {
  const fromProps = items.map((x) => x.id);
  const key = fromProps.join();
  const [ids, setIds] = useState(fromProps);
  const [drag, setDrag] = useState<Drag | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // Fresh data (saved elsewhere, an item added or removed, a failed save) replaces the local order.
  useEffect(() => {
    setIds(fromProps);
    setDrag(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const byId = new Map(items.map((x) => [x.id, x]));
  const commit = (from: number, to: number) => {
    if (from === to) return;
    const next = moveTo(ids, from, to);
    setIds(next);
    onOrder(next);
  };

  const start = (e: PointerEvent<HTMLButtonElement>, from: number) => {
    if (drag || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    haptic.select();
    const heights = [...(list.current?.children ?? [])].map((row) => row.getBoundingClientRect().height);
    setDrag({ pointerId: e.pointerId, from, to: from, startY: e.pageY, dy: 0, heights });
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dy = e.pageY - drag.startY;
    const to = dropIndex(drag.heights, drag.from, dy);
    if (to !== drag.to) haptic.select();
    setDrag({ ...drag, dy, to });
  };
  const end = (e: PointerEvent, drop: boolean) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDrag(null);
    if (drop) commit(drag.from, dropIndex(drag.heights, drag.from, e.pageY - drag.startY));
  };
  const arrows = (e: KeyboardEvent, from: number) => {
    const to = e.key === "ArrowUp" ? from - 1 : e.key === "ArrowDown" ? from + 1 : -1;
    if (to < 0 || to >= ids.length) return;
    e.preventDefault();
    commit(from, to);
  };

  /** The dragged row follows the finger; the rows it has passed make room. */
  const shift = (i: number): number => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    const h = drag.heights[drag.from] ?? 0;
    if (i > drag.from && i <= drag.to) return -h;
    return i < drag.from && i >= drag.to ? h : 0;
  };

  return (
    <ul ref={list} className="flex flex-col">
      {ids.map((id, i) => {
        const item = byId.get(id);
        if (!item) return null;
        const held = drag?.from === i;
        return (
          <li
            key={id}
            style={drag ? { transform: `translateY(${shift(i)}px)` } : undefined}
            className={`relative flex items-center border-b border-border bg-surface last:border-b-0 ${held ? "z-10 opacity-90" : drag ? "transition-transform duration-150" : ""}`}
          >
            <div className="min-w-0 flex-1">{children(item)}</div>
            {ids.length > 1 && (
              <Handle
                label={handleLabel}
                onPointerDown={(e) => start(e, i)}
                onPointerMove={move}
                onPointerUp={(e) => end(e, true)}
                onPointerCancel={(e) => end(e, false)}
                onKeyDown={(e) => arrows(e, i)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface HandleProps {
  label: string;
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: (e: PointerEvent) => void;
  onPointerCancel: (e: PointerEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

function Handle({ label, ...events }: HandleProps) {
  const ref = useRef<HTMLButtonElement>(null);
  // iOS may start scrolling the page despite `touch-action: none`, which cancels the drag. React's own touch
  // listeners are passive and cannot prevent that.
  useEffect(() => {
    const el = ref.current;
    const stop = (e: TouchEvent) => e.cancelable && e.preventDefault();
    el?.addEventListener("touchstart", stop, { passive: false });
    el?.addEventListener("touchmove", stop, { passive: false });
    return () => {
      el?.removeEventListener("touchstart", stop);
      el?.removeEventListener("touchmove", stop);
    };
  }, []);
  return (
    <button ref={ref} type="button" aria-label={label} className="-mr-3 flex h-12 w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-text-muted" {...events}>
      <GripVertical size={20} aria-hidden="true" />
    </button>
  );
}
