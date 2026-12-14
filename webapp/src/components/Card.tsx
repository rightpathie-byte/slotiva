// Card (05-design §6): surface, radius lg, border; pressable when it has onClick.
import type { HTMLAttributes } from "react";

interface Props extends HTMLAttributes<HTMLDivElement> {
  floating?: boolean;
}

export function Card({ floating, className = "", onClick, ...rest }: Props) {
  const base = `rounded-lg bg-surface ${floating ? "shadow-card" : "border border-border"}`;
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
