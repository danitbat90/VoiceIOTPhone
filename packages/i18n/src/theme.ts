export const THEMES = ["light", "dark"] as const;

export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "voice-iot-theme";

export function isTheme(value: string): value is Theme {
  return (THEMES as readonly string[]).includes(value);
}

export function systemTheme(): Theme {
  return "light";
}

export function readStoredTheme(): Theme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && isTheme(raw)) return raw;
  } catch {
    // Ignore private-mode / SSR storage failures.
  }
  return "light";
}

export function writeStoredTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore private-mode storage failures.
  }
}

export function applyDocumentTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme === "dark" ? "only dark" : "only light";
  root.style.backgroundColor = theme === "dark" ? "#17120E" : "#FCF9F2";
}
