// Master photo, or initials on one of 4 palette colors (05-design §2.4, §11).
import { useState } from "react";

const PALETTE = ["bg-[var(--av1-bg)] text-[var(--av1-text)]", "bg-[var(--av2-bg)] text-[var(--av2-text)]", "bg-[var(--av3-bg)] text-[var(--av3-text)]", "bg-[var(--av4-bg)] text-[var(--av4-text)]"];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

interface Props {
  name: string;
  photo: string | null;
  size?: number;
  index?: number;
}

export function Avatar({ name, photo, size = 48, index = 0 }: Props) {
  const [broken, setBroken] = useState(false);
  // Telegram file ids (tg:…) need the photo proxy of stage 6; until then — initials.
  const src = photo && photo.startsWith("/") && !broken ? photo : null;
  const style = { width: size, height: size };
  if (src) return <img src={src} alt="" width={size} height={size} style={style} loading="lazy" onError={() => setBroken(true)} className="shrink-0 rounded-full bg-surface-soft object-cover" />;
  return (
    <span style={{ ...style, fontSize: Math.round(size * 0.36) }} className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${PALETTE[index % PALETTE.length]}`}>
      {initials(name)}
    </span>
  );
}
