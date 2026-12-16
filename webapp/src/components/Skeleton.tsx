// Skeleton blocks in surface-soft with a 1.2 s shimmer (05-design §8). Shapes follow the content they replace.
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-lg ${className}`} aria-hidden="true" />;
}

/** Grey slot chips (§8). */
export function SlotsSkeleton() {
  return (
    <div className="grid grid-cols-4 gap-2">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-[46px] rounded-[15px]" />
      ))}
    </div>
  );
}
