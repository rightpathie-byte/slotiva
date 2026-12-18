// Bottom sheet (05-design §6, §9): rises in 280 ms over a 40% dim; tap outside or drag the handle down closes.
// Only the handle drags: a draggable body would block touch scrolling of long content.
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { Dock } from "./Dock";

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** The sheet brings bad news (E1): its title shakes once. */
  shake?: boolean;
  children: ReactNode;
}

export function BottomSheet({ open, onClose, title, shake, children }: Props) {
  const drag = useDragControls();
  const reduce = useReducedMotion();
  const away = reduce ? { opacity: 0 } : { y: "100%" };
  const duration = reduce ? 0.15 : 0.28;
  return (
    <Dock>
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40">
          <motion.div className="absolute inset-0 bg-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-xl bg-bg px-3 pt-2 pb-[calc(20px+var(--safe-bottom))]"
            initial={away}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={away}
            transition={{ duration, ease: [0.2, 0.8, 0.2, 1] }}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => info.offset.y > 80 && onClose()}
          >
            <div className="-mt-2 flex h-8 touch-none items-center justify-center" onPointerDown={(e) => drag.start(e)}>
              <div className="h-[5px] w-10 rounded-full bg-tint-strong" />
            </div>
            {title && <h2 className={`t-title mb-3 px-2 ${shake ? "shake [animation-delay:280ms]" : ""}`}>{title}</h2>}
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </Dock>
  );
}
