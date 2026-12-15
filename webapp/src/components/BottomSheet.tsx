// Bottom sheet (05-design §6, §9): rises in 280 ms over a 40% dim; tap outside or drag the handle down closes.
// Only the handle drags: a draggable body would block touch scrolling of long content.
import { AnimatePresence, motion, useDragControls } from "motion/react";
import type { ReactNode } from "react";
import { Dock } from "./Dock";

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export function BottomSheet({ open, onClose, title, children }: Props) {
  const drag = useDragControls();
  return (
    <Dock>
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40">
          <motion.div className="absolute inset-0 bg-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.28 }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-[28px] bg-surface px-4 pt-2 pb-[calc(20px+var(--safe-bottom))]"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => info.offset.y > 80 && onClose()}
          >
            <div className="-mt-2 flex h-8 touch-none items-center justify-center" onPointerDown={(e) => drag.start(e)}>
              <div className="h-1 w-10 rounded-full bg-border-dashed" />
            </div>
            {title && <h2 className="t-title mb-4">{title}</h2>}
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </Dock>
  );
}
