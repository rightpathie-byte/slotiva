// Number with a caption (05-design §6); `note` — the comparison with the previous period (A-09).
import { Card } from "./Card";

export function StatCard({ value, label, note }: { value: string; label: string; note?: string | null }) {
  return (
    <Card className="flex min-w-0 flex-auto flex-col gap-0.5 px-3 py-2.5">
      <span className="t-headline tnum truncate">{value}</span>
      <span className="t-micro truncate font-medium text-text-muted">{label}</span>
      {note && <span className="t-micro tnum truncate text-text-muted">{note}</span>}
    </Card>
  );
}
