import { useEffect, useState } from "react";
import { DevPage } from "./dev/DevPage";
import { t } from "./texts";

const DEV_HASH = "#/dev";

// Stage 1 placeholder: shows the theme (bg, surface card, serif title, accent line).
// Stage 3: + a temporary link to the API test screen (#/dev), removed in stage 5.
export function App() {
  const [dev, setDev] = useState(location.hash === DEV_HASH);
  useEffect(() => {
    const onHash = () => setDev(location.hash === DEV_HASH);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (dev) return <DevPage onClose={() => (location.hash = "")} />;

  return (
    <main className="flex min-h-screen flex-col justify-center px-5">
      <div className="rounded-3xl border border-border bg-surface p-6 shadow-card">
        <div className="mb-4 h-1.5 w-12 rounded-full bg-accent" />
        <h1 className="font-serif text-[32px] leading-[36px] font-bold text-text">{t("app.name")}</h1>
        <p className="mt-3 text-[15px] leading-5 text-text-muted">{t("app.about")}</p>
      </div>
      <button className="mt-6 self-center text-[13px] text-text-muted underline" onClick={() => (location.hash = DEV_HASH)}>
        API test
      </button>
    </main>
  );
}
