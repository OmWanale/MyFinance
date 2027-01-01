import { Link, useLocation } from "react-router-dom";
import { APP_NAME } from "@my-finance/shared";
import { Landmark } from "lucide-react";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/use-auth.js";
import { NAV_ITEMS } from "./nav-items.js";

export function BrandMark() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
        <Landmark className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="flex flex-col">
        <span className="text-sm font-semibold leading-none tracking-tight text-foreground">
          {APP_NAME}
        </span>
        <span className="mt-1 text-[11px] leading-none text-muted-foreground">
          Personal Workspace
        </span>
      </div>
    </div>
  );
}

export function SidebarNavContent({ onNavigate, staggered = false }) {
  const { pathname } = useLocation();
  const { user } = useAuth();

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center px-3",
          staggered && "mf-nav-chrome"
        )}
      >
        <BrandMark />
      </div>
      <Separator />
      <nav
        aria-label="Primary navigation"
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        <ul className="space-y-1">
          {NAV_ITEMS.map((item, idx) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <li
                key={item.slug}
                className={staggered ? "mf-nav-item" : undefined}
                style={
                  staggered
                    ? {
                        "--mf-item-index": idx,
                        "--mf-item-rev-index": NAV_ITEMS.length - 1 - idx
                      }
                    : undefined
                }
              >
                <Link
                  to={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs"
                      : "text-sidebar-foreground/80 hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-transform duration-200 ease-out group-hover:scale-110",
                      staggered && "mf-nav-icon"
                    )}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Separator />
      <div
        className={cn(
          "space-y-1 px-4 py-3",
          staggered && "mf-nav-chrome"
        )}
      >
        {user && (
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-foreground">
              {user.name}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {user.email}
            </p>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">
          Personal Finance Suite
        </p>
      </div>
    </div>
  );
}

export function AppSidebar() {
  return (
    <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
      <div className="sticky top-0 h-screen">
        <SidebarNavContent />
      </div>
    </aside>
  );
}
