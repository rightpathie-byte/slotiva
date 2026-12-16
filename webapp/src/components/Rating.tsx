// «★ 4,7»: a bare number after the master's title was not understood as a rating.
import { Star } from "lucide-react";
import { rating } from "../lib/format";
import { useT } from "../texts";

export function Rating({ avg, count }: { avg: number; count?: number }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Star size={14} className="fill-accent text-accent" aria-hidden="true" />
      <span className="sr-only">{t("adm.st.rating")}</span>
      <span className="tnum font-bold text-text">{rating(avg, t.lang)}</span>
      {count !== undefined && <span>({count})</span>}
    </span>
  );
}

/** Second line of a master: «Майстер манікюру  ★ 4,7 (35)». */
export function MasterNote({ title, rating: r, withCount }: { title: string; rating: { avg: number; count: number } | null; withCount?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span>{title}</span>
      {r && <Rating avg={r.avg} count={withCount ? r.count : undefined} />}
    </span>
  );
}
