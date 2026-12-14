// Client tab bar (05-design §4: 76 px incl. bottom safe area, 3 items, icons 24).
import { CalendarDays, House, UserRound } from "lucide-react";
import { useLocation } from "wouter";
import { useT } from "../texts";
import { haptic } from "../lib/telegram";

const TABS = [
  { path: "/", icon: House, key: "tab.home" },
  { path: "/my", icon: CalendarDays, key: "tab.my" },
  { path: "/profile", icon: UserRound, key: "tab.profile" },
] as const;

export function TabBar() {
  const t = useT();
  const [loc, navigate] = useLocation();
  return (
    <>
      <div className="h-[calc(64px+var(--safe-bottom))]" />
      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-border bg-surface px-6 pt-2 pb-[calc(10px+var(--safe-bottom))]">
        {TABS.map(({ path, icon: Icon, key }) => {
          const active = loc === path;
          return (
            <button
              key={path}
              type="button"
              onClick={() => {
                if (!active) {
                  haptic.select();
                  navigate(path);
                }
              }}
              className={`flex w-[88px] flex-col items-center gap-1 t-micro ${active ? "font-semibold text-accent" : "font-medium text-text-muted"}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={24} strokeWidth={2} aria-hidden="true" />
              {t(key)}
            </button>
          );
        })}
      </nav>
    </>
  );
}
