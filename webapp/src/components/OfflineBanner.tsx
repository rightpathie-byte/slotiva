// Offline banner (05-design §8): surface-soft strip at the top, «Немає з'єднання»; disappears by itself.
import { WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useT } from "../texts";

export function OfflineBanner() {
  const t = useT();
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return (
    <AnimatePresence>
      {offline && (
        <motion.div
          initial={{ y: -48 }}
          animate={{ y: 0 }}
          exit={{ y: -48 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-x-0 top-0 z-40 flex items-center justify-center gap-2 bg-surface-soft px-4 pb-2 pt-[calc(8px+var(--safe-top))] t-footnote font-semibold text-soft-text"
          role="status"
        >
          <WifiOff size={16} aria-hidden="true" />
          {t("e.offline")}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
