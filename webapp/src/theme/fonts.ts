// Fonts of the ACTIVE theme only, loaded lazily (docs/05-design.md §3).
// Each import() becomes a separate CSS chunk; @fontsource uses font-display: swap and unicode-range,
// so the browser downloads only the cyrillic/latin files that the page really uses.
import type { ThemeId } from "../../../shared/types";

type Loader = () => Promise<unknown[]>;

const loaders: Record<ThemeId, Loader> = {
  powder: () =>
    Promise.all([
      import("@fontsource/manrope/cyrillic-400.css"),
      import("@fontsource/manrope/latin-400.css"),
      import("@fontsource/manrope/cyrillic-500.css"),
      import("@fontsource/manrope/latin-500.css"),
      import("@fontsource/manrope/cyrillic-600.css"),
      import("@fontsource/manrope/latin-600.css"),
      import("@fontsource/manrope/cyrillic-700.css"),
      import("@fontsource/manrope/latin-700.css"),
      import("@fontsource/cormorant-garamond/cyrillic-700.css"),
      import("@fontsource/cormorant-garamond/latin-700.css"),
    ]),
  sage: () =>
    Promise.all([
      import("@fontsource/ibm-plex-sans/cyrillic-400.css"),
      import("@fontsource/ibm-plex-sans/latin-400.css"),
      import("@fontsource/ibm-plex-sans/cyrillic-500.css"),
      import("@fontsource/ibm-plex-sans/latin-500.css"),
      import("@fontsource/ibm-plex-sans/cyrillic-600.css"),
      import("@fontsource/ibm-plex-sans/latin-600.css"),
      import("@fontsource/ibm-plex-sans/cyrillic-700.css"),
      import("@fontsource/ibm-plex-sans/latin-700.css"),
      import("@fontsource/lora/cyrillic-700.css"),
      import("@fontsource/lora/latin-700.css"),
    ]),
  sand: () =>
    Promise.all([
      import("@fontsource/inter/cyrillic-400.css"),
      import("@fontsource/inter/latin-400.css"),
      import("@fontsource/inter/cyrillic-500.css"),
      import("@fontsource/inter/latin-500.css"),
      import("@fontsource/inter/cyrillic-600.css"),
      import("@fontsource/inter/latin-600.css"),
      import("@fontsource/inter/cyrillic-700.css"),
      import("@fontsource/inter/latin-700.css"),
      import("@fontsource/literata/cyrillic-700.css"),
      import("@fontsource/literata/latin-700.css"),
    ]),
};

const loaded = new Set<ThemeId>();

/** Starts loading the theme's font pair once; later calls are free. */
export function loadThemeFonts(theme: ThemeId): void {
  if (loaded.has(theme)) return;
  loaded.add(theme);
  loaders[theme]().catch(() => loaded.delete(theme));
}
