// In-content button (05-design §6): primary, soft, plain (quiet text), ghost, danger. `soft` follows --fill: white on the page, tinted in a card.
// Pressed: scale .97; disabled: 40% opacity; loading: spinner in place of the text, width unchanged.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { haptic } from "../lib/telegram";

type Variant = "primary" | "accent" | "soft" | "plain" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-on-accent",
  accent: "bg-accent text-on-accent",
  soft: "bg-fill text-text [&_svg]:text-accent",
  plain: "bg-transparent text-text-muted",
  ghost: "bg-transparent text-accent",
  danger: "bg-err-bg text-err-text",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** md — inside a card, lg — on its own, xl — the main action above the tab bar. */
  size?: "md" | "lg" | "xl";
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

export function Button({ variant = "primary", size = "md", loading, icon, block, className = "", children, onClick, disabled, ...rest }: Props) {
  const h = { md: "h-[46px] rounded-md px-4 t-callout font-semibold", lg: "h-[52px] rounded-[20px] px-5 t-body font-bold", xl: "h-14 rounded-lg px-5 t-headline" }[size];
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      onClick={(e) => {
        if (variant === "primary") haptic.light();
        onClick?.(e);
      }}
      className={`pressable relative inline-flex items-center justify-center gap-2 ${h} ${VARIANTS[variant]} ${block ? "w-full" : ""} disabled:opacity-40 ${className}`}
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
