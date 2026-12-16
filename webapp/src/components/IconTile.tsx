// Icon on a tinted rounded square (05-design §4: radius = 35% of the size).
import type { LucideIcon } from "lucide-react";

export function IconTile({ icon: Icon, size = 48, quiet = false }: { icon: LucideIcon; size?: number; quiet?: boolean }) {
  return (
    <span
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.35) }}
      className={`flex shrink-0 items-center justify-center ${quiet ? "bg-fill text-accent" : "bg-tint text-tint-accent"}`}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.46)} />
    </span>
  );
}
