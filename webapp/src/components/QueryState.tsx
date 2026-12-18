// Screen-level error (05-design §8): cloud-off icon, E17/E18 text, «Оновити».
import { CloudOff } from "lucide-react";
import { ApiError } from "../api/client";
import { useT, type TextKey } from "../texts";
import { EmptyState } from "./EmptyState";

/** Text key for an error a person should see (E16–E18). */
export function errorKey(err: unknown): TextKey {
  if (err instanceof ApiError) {
    if (err.code === "NETWORK") return "e.network";
    if (err.code === "INIT_DATA_EXPIRED") return "e.session";
    if (err.code === "DEMO_BUSY") return "e.demo_busy";
    if (err.code === "DEMO_LIMIT") return "e.demo_limit";
    if (err.code === "RATE_LIMITED") return "e.rate";
    if (err.code === "DEADLINE_PASSED") return "e.resch_late";
    if (err.code === "PAYMENT_FAILED") return "t.pay_unavailable";
  }
  return "e.server";
}

export function ScreenError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useT();
  return <EmptyState icon={CloudOff} text={t(errorKey(error))} action={{ label: t("e.refresh"), onClick: onRetry }} />;
}
