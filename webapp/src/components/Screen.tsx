// Screen shell: slide transition between steps (05-design §9: 220 ms, back = reverse), native BackButton,
// step label + display title. Outside Telegram a small in-page «back» stands in for the native one.
import { ChevronLeft } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { showBackButton, tg } from "../lib/telegram";
import { navDirection } from "../lib/nav";
import { RoleSwitcher } from "./RoleSwitcher";

export function useBackButton(onBack: (() => void) | null): void {
  const cb = useRef(onBack);
  cb.current = onBack;
  const enabled = onBack !== null;
  useEffect(() => {
    if (!enabled) return;
    return showBackButton(() => cb.current?.());
  }, [enabled]);
}

interface Props {
  children: ReactNode;
  onBack?: (() => void) | null;
  className?: string;
  /** Demo: the «Демо» capsule above the content — only on the main screens of the staff roles (decision 106). */
  switcher?: boolean;
}

export function Screen({ children, onBack = null, className = "", switcher = false }: Props) {
  useBackButton(onBack);
  // The page itself scrolls, so without this a new screen opens in the middle. The braces matter: newer browsers
  // return a promise from scrollTo, and React would take it for a cleanup function.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const reduce = useReducedMotion();
  const dir = navDirection();
  const x = reduce ? 0 : dir === "forward" ? 48 : dir === "back" ? -48 : 0;
  return (
    <motion.main
      initial={{ opacity: 0, x }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: reduce ? 0.15 : 0.22, ease: [0.2, 0.8, 0.2, 1] }}
      className={`pt-safe ${className}`}
    >
      {!tg && onBack && (
        <button type="button" onClick={onBack} className="t-body ml-2 mt-2 flex h-11 items-center gap-0.5 px-2 text-accent">
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
      )}
      {switcher && <RoleSwitcher className="mx-3 mt-2" />}
      {children}
    </motion.main>
  );
}

export function StepHeader({ label, title, subtitle }: { label?: string; title: string; subtitle?: string }) {
  return (
    <header className="flex flex-col gap-1 px-2 pb-0.5">
      {label && <span className="t-footnote truncate font-semibold text-text-muted">{label}</span>}
      <h1 className="t-display">{title}</h1>
      {subtitle && <p className="t-callout text-text-muted">{subtitle}</p>}
    </header>
  );
}
