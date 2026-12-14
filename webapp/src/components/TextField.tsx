// Text input / textarea in the theme. On focus it scrolls itself into the middle, so the phone keyboard
// does not cover it (08-quality §5.2 #24).
import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";

const BOX = "w-full rounded-md border border-border bg-surface px-4 t-body text-text placeholder:text-text-muted focus:border-accent focus:outline-none";
const reveal = (e: { currentTarget: HTMLElement }) => {
  const el = e.currentTarget;
  setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
};

export function TextField({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="t-footnote font-semibold text-text-muted">{label}</span>
      <input {...rest} onFocus={reveal} className={`${BOX} h-12`} />
    </label>
  );
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} onFocus={reveal} className={`${BOX} min-h-28 resize-none py-3`} />;
}
