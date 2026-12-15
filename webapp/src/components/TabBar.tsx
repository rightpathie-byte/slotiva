// Tab bars of the client and the admin (05-design §4: 76 px incl. bottom safe area, icons 24).
import { CalendarDays, ChartColumn, Ellipsis, House, UserRound, UsersRound } from "lucide-react";
import { useLocation } from "wouter";
import { useT } from "../texts";
import { Dock } from "./Dock";
import { haptic } from "../lib/telegram";

const CLIENT_TABS = [
  { path: "/", icon: House, key: "tab.home" },
  { path: "/my", icon: CalendarDays, key: "tab.my" },
  { path: "/profile", icon: UserRound, key: "tab.profile" },
] as const;
const ADMIN_TABS = [
  { path: "/admin", icon: CalendarDays, key: "adm.tab.schedule" },
  { path: "/admin/clients", icon: UsersRound, key: "adm.tab.clients" },
  { path: "/admin/stats", icon: ChartColumn, key: "adm.tab.stats" },
  { path: "/admin/more", icon: Ellipsis, key: "adm.tab.more" },
] as const;

export function TabBar({ kind = "client" }: { kind?: "client" | "admin" }) {
  const t = useT();
  const [loc, navigate] = useLocation();
  return (
    <>
      <div className="h-[calc(64px+var(--safe-bottom))]" />
      <Dock>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-border bg-surface px-3 pt-2 pb-[calc(10px+var(--safe-bottom))]">
        {(kind === "admin" ? ADMIN_TABS : CLIENT_TABS).map(({ path, icon: Icon, key }) => {
          const active = loc === path || (path === "/admin" && loc.startsWith("/admin/booking/"));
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
              className={`flex w-[82px] flex-col items-center gap-1 t-micro ${active ? "font-semibold text-accent" : "font-medium text-text-muted"}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={24} strokeWidth={2} aria-hidden="true" />
              {t(key)}
            </button>
          );
        })}
      </nav>
      </Dock>
    </>
  );
}
