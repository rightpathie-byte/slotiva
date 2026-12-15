// A short warning inside a form (E10, E20).
import { TriangleAlert } from "lucide-react";

export function Notice({ text }: { text: string }) {
  return (
    <p className="t-footnote flex items-start gap-2 rounded-md bg-wait-bg p-3 text-wait-text">
      <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden="true" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}
