// «name — value» line on S-CONFIRM (05-design §6). Long values wrap, the label never shrinks.
import type { ReactNode } from "react";

export function SummaryRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <span className="t-callout shrink-0 text-text-muted">{label}</span>
      <span className="t-callout min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{value}</span>
    </div>
  );
}
