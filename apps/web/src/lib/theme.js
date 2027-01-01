const THEME_STORAGE_KEY = "my_finance_theme";
const VALID_THEMES = new Set(["light", "dark", "system"]);

let activeMediaQuery = null;
let activeListener = null;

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

  document.documentElement.classList.toggle("dark", resolveIsDark(normalized));
  document.documentElement.style.colorScheme = resolveIsDark(normalized)
    ? "dark"
    : "light";

  if (normalized === "system" && typeof window !== "undefined" && window.matchMedia) {
    activeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    activeListener = (event) => {
      document.documentElement.classList.toggle("dark", Boolean(event.matches));
      document.documentElement.style.colorScheme = event.matches
        ? "dark"
        : "light";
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
