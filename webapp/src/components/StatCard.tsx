// Number with a caption (05-design §6); `note` — the comparison with the previous period (A-09).
import { Card } from "./Card";

export function StatCard({ value, label, note }: { value: string; label: string; note?: string | null }) {
  return (
    <Card className="flex min-w-0 flex-auto flex-col gap-0.5 px-3.5 py-3 max-[350px]:px-2">
      <span className="text-[13px] leading-[18px] text-text-muted [overflow-wrap:anywhere]">{label}</span>
      <span className="t-headline tnum">{value}</span>
      {note && <span className="tnum text-[13px] leading-[18px] text-text-muted">{note}</span>}
    </Card>
  );
}
