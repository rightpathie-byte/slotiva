// Skeleton blocks in surface-soft with a 1.2 s shimmer (05-design §8). Shapes follow the content they replace.
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-md ${className}`} aria-hidden="true" />;
}

/** Six grey slot chips (§8). */
export function SlotsSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-2">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-11 rounded-full" />
      ))}
    </div>
  );
}
