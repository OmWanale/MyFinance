import { useEffect, useState } from "react";
import { LogOut, Loader2, WifiOff } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { APP_NAME } from "@my-finance/shared";
import { ConfirmDialog } from "@/components/finance/confirm-dialog.jsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth.js";
import { getNavItemByPathname } from "./nav-items.js";
import { MobileNav } from "./mobile-nav.jsx";
import { ThemeToggle } from "./theme-toggle.jsx";

export function AppHeader() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const activeItem = getNavItemByPathname(pathname);
  const title = activeItem?.label ?? APP_NAME;

  const handleConfirmLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
      setConfirmOpen(false);
      navigate("/login", { replace: true });
    } catch {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/90 px-3 backdrop-blur-sm sm:gap-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <MobileNav />
          <h1 className="truncate text-base font-semibold tracking-tight text-foreground sm:text-lg">
            {title}
          </h1>
          {isOffline && (
            <Badge
              variant="outline"
              role="status"
              aria-live="polite"
              className="shrink-0 gap-1 border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200"
            >
              <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Offline</span>
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <Badge
            variant="outline"
            className="hidden text-muted-foreground sm:inline-flex"
          >
            INR &middot; IST
          </Badge>
          {user && (
            <span className="hidden max-w-44 truncate text-sm text-muted-foreground md:inline">
              {user.name}
            </span>
          )}
          <ThemeToggle />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Sign out"
            onClick={() => setConfirmOpen(true)}
            disabled={isLoggingOut}
            className="h-9 px-2.5 sm:px-3"
          >
            {isLoggingOut ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <LogOut aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!isLoggingOut) setConfirmOpen(nextOpen);
        }}
        title="Log out of My Finance?"
        description="Are you sure you want to log out? You will need to sign in again to access your workspace."
        confirmLabel="Log out"
        confirmVariant="destructive"
        isLoading={isLoggingOut}
        onConfirm={handleConfirmLogout}
      />
    </>
  );
}
