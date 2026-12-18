// prefers-reduced-motion (05-design §9) for what neither CSS nor `motion` can decide by itself.

/** Scrolling done by the app: a jump instead of a glide when the phone asks for less motion. */
export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
