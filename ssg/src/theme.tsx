import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { syncDesktopTheme } from "./desktop-window";
import { THEME_CONFIG, readThemePreference, type ThemeId } from "./theme-config";

const ThemeContext = createContext<{
  id: ThemeId;
  select: (id: ThemeId) => void;
}>({ id: THEME_CONFIG.defaultTheme, select: () => {} });

export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [id, select] = useState(readThemePreference);
  useLayoutEffect(() => {
    const theme = THEME_CONFIG.options.find(item => item.id === id)!;
    const root = document.documentElement;
    root.dataset.theme = id;
    root.style.colorScheme = theme.scheme;
    for (const [name, value] of Object.entries(theme.colors)) root.style.setProperty(name, value);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.colors["--header-start"]);
    void syncDesktopTheme(theme);
    try {
      localStorage.setItem(THEME_CONFIG.storageKey, id);
    } catch {
      // Keep the current choice in memory if the browser disallows storage.
    }
  }, [id]);
  return <ThemeContext.Provider value={{ id, select }}>{children}</ThemeContext.Provider>;
}
