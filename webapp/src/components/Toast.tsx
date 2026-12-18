// Toasts (05-design §6, §9): at the top under Telegram's header, 3 s, swipe up closes; info / success / error.
// An error toast may carry an action («Спробувати ще раз», E17).
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useSyncExternalStore } from "react";
import { haptic } from "../lib/telegram";

type Kind = "info" | "success" | "error";

interface ToastItem {
  id: number;
  kind: Kind;
  text: string;
  action?: { label: string; onClick: () => void };
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function dismissToast(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

export function toast(kind: Kind, text: string, action?: ToastItem["action"]): void {
  const id = ++seq;
  items = [...items.filter((t) => t.text !== text), { id, kind, text, action }].slice(-2);
  emit();
  if (kind === "success") haptic.success();
  else if (kind === "error") haptic.warning();
  setTimeout(() => dismissToast(id), action ? 5000 : 3000);
}

const ICON = { info: Info, success: CheckCircle2, error: AlertCircle };
const TONE: Record<Kind, string> = {
  info: "bg-surface text-text border border-border",
  success: "bg-ok-bg text-ok-text",
  error: "bg-err-bg text-err-text",
};

export function Toaster() {
  const reduce = useReducedMotion();
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 px-4 pt-[calc(8px+var(--safe-top))]">
      <AnimatePresence>
        {list.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ y: -40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -40, opacity: 0 }}
              transition={{ duration: reduce ? 0.15 : 0.2 }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              onDragEnd={(_, info) => info.offset.y < -20 && dismissToast(t.id)}
              role="status"
              className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-md px-4 py-3 ${TONE[t.kind]}`}
            >
              <Icon size={20} className="shrink-0" aria-hidden="true" />
              <span className="t-callout flex-1 font-medium">{t.text}</span>
              {t.action && (
                <button
                  type="button"
                  className="t-callout shrink-0 font-bold underline underline-offset-2"
                  onClick={() => {
                    dismissToast(t.id);
                    t.action?.onClick();
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
