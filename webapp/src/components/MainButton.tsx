// Native Telegram MainButton (05-design §1, §6). Outside Telegram it renders an in-page stand-in at the bottom,
// so the app can be checked in a plain browser. The text crossfades on change (Telegram does it natively).
import { useEffect, useRef } from "react";
import { onMainButton, setMainButton, tg } from "../lib/telegram";
import { Button } from "./Button";

interface Props {
  text: string;
  onClick: () => void;
  disabled?: boolean;
  progress?: boolean;
  /** Line above the button (e.g. «2 послуги · 2 год 15 хв · 1 100 грн»). */
  summary?: React.ReactNode;
}

export function MainButton({ text, onClick, disabled = false, progress = false, summary }: Props) {
  const cb = useRef(onClick);
  cb.current = onClick;

  useEffect(() => {
    if (!tg) return;
    const off = onMainButton(() => cb.current());
    return () => {
      off();
      setMainButton({ text: "", visible: false, active: false, progress: false });
    };
  }, []);

  useEffect(() => {
    setMainButton({ text, visible: true, active: !disabled, progress });
  }, [text, disabled, progress]);

  if (tg) {
    // Native button: only the summary line is ours, pinned above Telegram's bottom bar.
    return summary ? (
      <>
        <div className="h-14" />
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-4 py-3 pb-[calc(12px+var(--safe-bottom))]">{summary}</div>
      </>
    ) : null;
  }

  return (
    <>
      <div className={summary ? "h-36" : "h-24"} />
      <div className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 border-t border-border bg-surface px-4 pt-3 pb-[calc(16px+var(--safe-bottom))]">
        {summary}
        <Button size="lg" block disabled={disabled} loading={progress} onClick={onClick}>
          {text}
        </Button>
      </div>
    </>
  );
}
