// In-content button (05-design §6): primary (cta), accent, soft, ghost, danger.
// Pressed: scale .97; disabled: 40% opacity; loading: spinner in place of the text, width unchanged.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { haptic } from "../lib/telegram";

type Variant = "primary" | "accent" | "soft" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-cta-bg text-cta-text",
  accent: "bg-accent text-on-accent",
  soft: "bg-surface-soft text-soft-text",
  ghost: "bg-transparent text-accent",
  danger: "bg-err-bg text-err-text",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

export function Button({ variant = "primary", size = "md", loading, icon, block, className = "", children, onClick, disabled, ...rest }: Props) {
  const h = size === "lg" ? "h-[52px] t-headline" : "h-11 t-body font-semibold";
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      onClick={(e) => {
        if (variant === "primary") haptic.light();
        onClick?.(e);
      }}
      className={`pressable relative inline-flex items-center justify-center gap-2 rounded-full px-5 ${h} ${VARIANTS[variant]} ${block ? "w-full" : ""} disabled:opacity-40 ${className}`}
    >
      <span className={`inline-flex items-center gap-2 ${loading ? "invisible" : ""}`}>
        {icon}
        {children}
      </span>
      {loading && <Spinner className="absolute" />}
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-hidden="true" />;
}
