import { Skeleton } from "./Skeleton";

/** A tap before the next screens have arrived: their outline, not a blank page (05-design §8). */
export function ScreenLoading() {
  return (
    <main className="pt-safe flex flex-col gap-2.5 px-3">
      <Skeleton className="mt-3 h-10 w-2/3" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </main>
  );
}
