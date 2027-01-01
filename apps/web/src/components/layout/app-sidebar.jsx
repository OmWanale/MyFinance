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
      <div className="flex h-14 shrink-0 items-center px-3">
        <BrandMark />
      </div>
      <Separator />
      <nav
        aria-label="Primary navigation"
        className={cn(
          "flex-1 overflow-y-auto px-3 py-4",
          staggered && "mf-nav-list"
        )}
      >
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <li key={item.slug}>
                <Link
                  to={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/80 hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Separator />
      <div className="space-y-1 px-4 py-3">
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
