// Text input / textarea in the theme. On focus it scrolls itself into the middle, so the phone keyboard
// does not cover it (08-quality §5.2 #24).
import { Search } from "lucide-react";
import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { scrollBehavior } from "../lib/motion";

/** 16 px is a must: iOS zooms the whole page in on focus of a smaller field, and it then scrolls sideways. */
const BOX = "w-full min-w-0 appearance-none rounded-md border-2 border-transparent bg-fill px-3.5 text-[16px] leading-5 text-text placeholder:text-text-muted focus:border-accent focus:outline-none aria-invalid:border-err-text";
const reveal = (e: { currentTarget: HTMLElement }) => {
  const el = e.currentTarget;
  setTimeout(() => el.scrollIntoView({ block: "center", behavior: scrollBehavior() }), 300);
};

export function TextField({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="t-footnote font-semibold text-text-muted">{label}</span>
      <input {...rest} onFocus={reveal} className={`${BOX} h-12`} />
    </label>
  );
}

/** One white line with a magnifier; the hint inside is the label. */
export function SearchField({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="relative block">
      <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
      <input {...rest} type="search" autoComplete="off" aria-label={label} placeholder={label} className={`${BOX} h-14 rounded-lg pl-12`} />
    </label>
  );
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} onFocus={reveal} className={`${BOX} min-h-28 resize-none py-3`} />;
}
