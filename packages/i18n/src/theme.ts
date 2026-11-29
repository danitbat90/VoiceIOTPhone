import {
  DEFAULT_PALETTE_ID,
  PALETTE_CSS_KEYS,
  isPaletteId,
  normalizePaletteId,
  paletteCssVariables,
  paletteTokens,
  type PaletteId,
} from "./palettes";

export const THEMES = ["light", "dark"] as const;

export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "voice-iot-theme";
export const PALETTE_STORAGE_KEY = "voice-iot-palette";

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

export function readStoredPalette(): PaletteId {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (raw && isPaletteId(raw)) return raw;
  } catch {
    // Ignore private-mode / SSR storage failures.
  }
  return DEFAULT_PALETTE_ID;
}

export function writeStoredPalette(paletteId: PaletteId): void {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, paletteId);
  } catch {
    // Ignore private-mode storage failures.
  }
}

export function applyDocumentTheme(theme: Theme, paletteId?: PaletteId | null): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme === "dark" ? "only dark" : "only light";
  if (!paletteId) {
    delete root.dataset.palette;
    for (const key of PALETTE_CSS_KEYS) root.style.removeProperty(key);
    root.style.backgroundColor = theme === "dark" ? "#17120E" : "#FCF9F2";
    return;
  }
  const tokens = paletteTokens(normalizePaletteId(paletteId), theme);
  root.dataset.palette = normalizePaletteId(paletteId);
  for (const [key, value] of Object.entries(paletteCssVariables(tokens))) {
    root.style.setProperty(key, value);
  }
  root.style.backgroundColor = tokens.background;
}
