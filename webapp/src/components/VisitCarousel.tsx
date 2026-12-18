// All masters of one visit in the admin's card (decision 121): one slide each, side by side. The slide in view is the
// booking the buttons below are about. The next one peeks in from the side, so it is clear there is more.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { scrollBehavior } from "../lib/motion";
import { haptic } from "../lib/telegram";

/** The scroll counts as finished when nothing has moved for this long. */
const SETTLE_MS = 100;

interface Props {
  ids: readonly string[];
  selected: string;
  onSelect: (id: string) => void;
  label: string;
  render: (id: string) => ReactNode;
}

export function VisitCarousel({ ids, selected, onSelect, label, render }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const at = Math.max(0, ids.indexOf(selected));

  // Slides are equally wide, so their places divide the whole way evenly.
  const place = (el: HTMLElement, i: number) => ((el.scrollWidth - el.clientWidth) * i) / Math.max(1, ids.length - 1);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = place(box.current, at);
    return () => clearTimeout(timer.current);
  }, [at, ids.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const settle = () => {
    const el = box.current;
    const way = el ? el.scrollWidth - el.clientWidth : 0;
    if (!el || way <= 0) return;
    const i = Math.round((el.scrollLeft / way) * (ids.length - 1));
    // A finger holding the slide half-way: wait for it to let go.
    if (Math.abs(el.scrollLeft - place(el, i)) > 2) return;
    const id = ids[i];
    if (!id || id === selected) return;
    haptic.select();
    onSelect(id);
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        role="group"
        aria-label={label}
        onScroll={() => {
          clearTimeout(timer.current);
          timer.current = window.setTimeout(settle, SETTLE_MS);
        }}
        className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain px-3"
      >
        {ids.map((id, i) => (
          <button
            key={id}
            type="button"
            aria-current={id === selected}
            onClick={() => box.current?.scrollTo({ left: place(box.current, i), behavior: scrollBehavior() })}
            className="w-[88%] shrink-0 snap-center rounded-lg bg-surface p-4 text-left"
          >
            {render(id)}
          </button>
        ))}
      </div>
      <div className="flex justify-center gap-1.5" aria-hidden="true">
        {ids.map((id) => (
          <span key={id} className={`h-1.5 rounded-full transition-all duration-150 ${id === selected ? "w-5 bg-accent" : "w-1.5 bg-tint-strong"}`} />
        ))}
      </div>
    </div>
  );
}
