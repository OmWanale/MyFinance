const THEME_STORAGE_KEY = "my_finance_theme";
const VALID_THEMES = new Set(["light", "dark", "system"]);
const SYSTEM_BAR_LIGHT = "#ffffff";
const SYSTEM_BAR_DARK = "#0b111b";

let activeMediaQuery = null;
let activeListener = null;

function syncSystemThemeColor(isDark) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isDark ? SYSTEM_BAR_DARK : SYSTEM_BAR_LIGHT);
  }
}

function resolveIsDark(theme) {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return Boolean(
    typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)")?.matches
  );
}

export function getStoredTheme() {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw && VALID_THEMES.has(raw) ? raw : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme = "light") {
  if (typeof document === "undefined") return;
  const normalized = VALID_THEMES.has(theme) ? theme : "light";

  if (activeMediaQuery && activeListener) {
    activeMediaQuery.removeEventListener?.("change", activeListener);
    activeMediaQuery = null;
    activeListener = null;
  }

  const isDark = resolveIsDark(normalized);
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
  syncSystemThemeColor(isDark);

  if (normalized === "system" && typeof window !== "undefined" && window.matchMedia) {
    activeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    activeListener = (event) => {
      const matches = Boolean(event.matches);
      document.documentElement.classList.toggle("dark", matches);
      document.documentElement.style.colorScheme = matches ? "dark" : "light";
      syncSystemThemeColor(matches);
    };
    activeMediaQuery.addEventListener?.("change", activeListener);
  }
}

let themeTransitionTimer = null;

export function saveAndApplyTheme(theme) {
  const normalized = VALID_THEMES.has(theme) ? theme : "light";
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors (e.g., restricted browsing contexts)
  }
  if (typeof document !== "undefined") {
    document.documentElement.classList.add("theme-switching");
    if (themeTransitionTimer) clearTimeout(themeTransitionTimer);
    themeTransitionTimer = setTimeout(() => {
      document.documentElement.classList.remove("theme-switching");
      themeTransitionTimer = null;
    }, 240);
  }
  applyTheme(normalized);
}
