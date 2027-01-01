import { useEffect, useState } from "react";
import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth.js";
import { requestJson } from "@/lib/api-client.js";
import { getStoredTheme, saveAndApplyTheme } from "@/lib/theme.js";

function resolveCurrentlyDark(theme) {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return Boolean(
    typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)")?.matches
  );
}

export function ThemeToggle() {
  const { isAuthenticated, getCsrfToken } = useAuth();
  const [isDark, setIsDark] = useState(() =>
    resolveCurrentlyDark(getStoredTheme())
  );

  useEffect(() => {
    const sync = () =>
      setIsDark(document.documentElement.classList.contains("dark"));
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"]
    });
    return () => observer.disconnect();
  }, []);

  const handleToggle = () => {
    const nextTheme = isDark ? "light" : "dark";
    saveAndApplyTheme(nextTheme);
    setIsDark(nextTheme === "dark");

    if (isAuthenticated) {
      getCsrfToken()
        .then((token) =>
          requestJson(API_ROUTES.SETTINGS_PREFERENCES, {
            method: "PATCH",
            headers: { [CSRF_HEADER_NAME]: token },
            body: JSON.stringify({ theme: nextTheme })
          })
        )
        .catch(() => {
          // Local theme already applied; ignore background sync failures.
        });
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={handleToggle}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="h-9 w-9 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}
