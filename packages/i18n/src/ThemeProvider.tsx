import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_PALETTE_ID,
  isPaletteId,
  normalizePaletteId,
  type PaletteId,
} from "./palettes";
import {
  applyDocumentTheme,
  readStoredPalette,
  readStoredTheme,
  writeStoredPalette,
  writeStoredTheme,
  type Theme,
} from "./theme";

interface ThemeValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  paletteId: PaletteId;
  savedPaletteId: PaletteId;
  palettePreview: PaletteId | null;
  previewPalette: (id: PaletteId) => void;
  cancelPalettePreview: () => void;
  syncSavedPalette: (themeId: string | null | undefined) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({
  children,
  palettes = true,
}: {
  children: ReactNode;
  /** Device surfaces keep their own appearance and do not apply a restaurant palette. */
  palettes?: boolean;
}) {
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === "undefined") return "light";
    return readStoredTheme();
  });
  const [savedPalette, setSavedPalette] = useState<PaletteId>(() => {
    if (typeof window === "undefined" || !palettes) return DEFAULT_PALETTE_ID;
    return readStoredPalette();
  });
  const [palettePreview, setPalettePreview] = useState<PaletteId | null>(null);
  const paletteId = palettePreview ?? savedPalette;
  const previousSaved = useRef(savedPalette);

  useEffect(() => {
    if (previousSaved.current === savedPalette) return;
    previousSaved.current = savedPalette;
    setPalettePreview(null);
  }, [savedPalette]);

  useEffect(() => {
    if (palettes) {
      applyDocumentTheme(theme, paletteId);
      writeStoredPalette(savedPalette);
    } else {
      applyDocumentTheme(theme);
    }
    writeStoredTheme(theme);
  }, [theme, paletteId, savedPalette, palettes]);

  const syncSavedPalette = useCallback((themeId: string | null | undefined) => {
    if (!palettes) return;
    const next = normalizePaletteId(themeId);
    setSavedPalette((current) => (current === next ? current : next));
  }, [palettes]);

  const previewPalette = useCallback((id: PaletteId) => {
    if (!palettes || !isPaletteId(id)) return;
    setPalettePreview(id);
  }, [palettes]);

  const cancelPalettePreview = useCallback(() => {
    setPalettePreview(null);
  }, []);

  const value = useMemo<ThemeValue>(
    () => ({
      theme,
      setTheme: setThemeState,
      toggleTheme: () => setThemeState((prev) => (prev === "dark" ? "light" : "dark")),
      paletteId,
      savedPaletteId: savedPalette,
      palettePreview,
      previewPalette,
      cancelPalettePreview,
      syncSavedPalette,
    }),
    [theme, paletteId, savedPalette, palettePreview, previewPalette, cancelPalettePreview, syncSavedPalette],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}
