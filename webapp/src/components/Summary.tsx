// Line above the main button: what is chosen (the names shrink, the tail never does) and the price.
export function Summary({ left, tail, price }: { left: string; tail: string; price: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-2 t-callout">
      <span className="flex min-w-0 text-text-muted">
        <span className="truncate">{left}</span>
        <span className="shrink-0 whitespace-pre">{tail}</span>
      </span>
      <span className="tnum shrink-0 font-bold">{price}</span>
    </div>
  );
}
