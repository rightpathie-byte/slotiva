import { t } from "./texts";

// Stage 1 placeholder: shows the theme (bg, surface card, serif title, accent line).
export function App() {
  return (
    <main className="flex min-h-screen flex-col justify-center px-5">
      <div className="rounded-3xl border border-border bg-surface p-6 shadow-card">
        <div className="mb-4 h-1.5 w-12 rounded-full bg-accent" />
        <h1 className="font-serif text-[32px] leading-[36px] font-bold text-text">{t("app.name")}</h1>
        <p className="mt-3 text-[15px] leading-5 text-text-muted">{t("app.about")}</p>
      </div>
    </main>
  );
}
