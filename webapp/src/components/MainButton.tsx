// Native Telegram MainButton (05-design §1, §6). Outside Telegram it renders an in-page stand-in at the bottom,
// so the app can be checked in a plain browser. The text crossfades on change (Telegram does it natively).
import { useEffect, useRef } from "react";
import { haptic, onMainButton, setMainButton, tg } from "../lib/telegram";
import { Button } from "./Button";
import { Dock } from "./Dock";

interface Props {
  text: string;
  onClick: () => void;
  disabled?: boolean;
  progress?: boolean;
  /** Line above the button (e.g. «2 послуги · 2 год 15 хв · 1 100 грн»). */
  summary?: React.ReactNode;
  /** Our own button inside Telegram too: on iPhone the native one loses its text on a form with a keyboard (decision 57). */
  inPage?: boolean;
}

export function MainButton({ text, onClick, disabled = false, progress = false, summary, inPage = false }: Props) {
  const native = tg !== null && !inPage;
  const cb = useRef(onClick);
  cb.current = onClick;
  const shown = useRef(false);

  useEffect(() => {
    if (!native) return;
    const off = onMainButton(() => {
      haptic.light(); // like our own primary button (§9): Telegram gives none of its own
      cb.current();
    });
    return () => {
      off();
      shown.current = false;
      setMainButton({ text: "", visible: false, active: false, progress: false });
    };
  }, [native]);

  // The first state goes at once; later ones are merged: two changes within one animation of the native button may
  // leave it without a text.
  useEffect(() => {
    if (!native) return;
    const apply = () => setMainButton({ text, visible: true, active: !disabled, progress });
    if (!shown.current || progress) {
      shown.current = true;
      apply();
      return;
    }
    const timer = setTimeout(apply, 80);
    return () => clearTimeout(timer);
  }, [native, text, disabled, progress]);

  if (native) {
    // Native button: only the summary line is ours, pinned above Telegram's bottom bar.
    return summary ? (
      <>
        <div className="h-14" />
        <Dock>
        <div className="fixed inset-x-0 bottom-0 z-20 bg-bg px-4 py-2.5 pb-[calc(10px+var(--safe-bottom))]">{summary}</div>
        </Dock>
      </>
    ) : null;
  }

  return (
    <>
      <div className={summary ? "h-36" : "h-24"} />
      <Dock>
      <div className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-bg px-3 pt-2.5 pb-[calc(16px+var(--safe-bottom))]">
        {summary}
        <Button size="xl" block disabled={disabled} loading={progress} onClick={onClick}>
          {text}
        </Button>
      </div>
      </Dock>
    </>
  );
}
