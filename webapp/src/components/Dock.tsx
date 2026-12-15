// Things pinned to the window (tab bar, floating button, sheets) live outside the animated screen: inside it they
// would fade and move together with every transition.
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export function Dock({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
