// Card (05-design §6): surface, radius 24, no border; pressable when it has onClick.
import type { HTMLAttributes } from "react";

export function Card({ className = "", onClick, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const base = "rounded-lg bg-surface";
  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClick(e as never)}
        className={`pressable ${base} ${className}`}
        {...rest}
      />
    );
  }
  return <div className={`${base} ${className}`} {...rest} />;
}
