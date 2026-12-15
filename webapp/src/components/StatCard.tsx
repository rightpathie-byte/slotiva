// Number with a caption (05-design §6).
import { Card } from "./Card";

export function StatCard({ value, label }: { value: string; label: string }) {
  return (
    <Card className="flex min-w-0 flex-auto flex-col gap-0.5 px-3 py-2.5">
      <span className="t-headline tnum truncate">{value}</span>
      <span className="t-micro truncate font-medium text-text-muted">{label}</span>
    </Card>
  );
}
