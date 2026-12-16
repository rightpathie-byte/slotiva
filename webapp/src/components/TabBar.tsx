// Tab bars of the client and the admin (05-design §4): a floating card; the screen's main action may sit above it.
import { CalendarDays, ChartColumn, Ellipsis, House, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { useLocation } from "wouter";
import { useT } from "../texts";
import { Dock } from "./Dock";
import { haptic } from "../lib/telegram";
import { Button } from "./Button";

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

interface Props {
  kind?: "client" | "admin";
  /** The main action of the screen, pinned above the bar. */
  action?: { label: string; icon?: LucideIcon; onClick: () => void };
}

export function TabBar({ kind = "client", action }: Props) {
  const t = useT();
  const [loc, navigate] = useLocation();
  return (
    <>
      <div className={action ? "h-[calc(156px+var(--safe-bottom))]" : "h-[calc(88px+var(--safe-bottom))]"} />
      <Dock>
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-linear-to-t from-bg from-85% to-transparent px-3 pt-4 pb-[calc(12px+var(--safe-bottom))]">
          {action && (
            <Button size="xl" block className="pointer-events-auto" icon={action.icon && <action.icon size={22} aria-hidden="true" />} onClick={action.onClick}>
              {action.label}
            </Button>
          )}
          <nav className="pointer-events-auto flex rounded-[26px] bg-surface p-[5px]">
            {(kind === "admin" ? ADMIN_TABS : CLIENT_TABS).map(({ path, icon: Icon, key }) => {
              const active = loc === path || (path === "/admin" && /^\/admin\/(day$|booking\/)/.test(loc));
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
                  className={`t-micro flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[21px] ${active ? "bg-tint font-bold text-tint-accent" : "font-medium text-text-muted"}`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={21} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                  <span className="max-w-full truncate">{t(key)}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </Dock>
    </>
  );
}
