/** Shared by the first paint script, the app and installation icons. */
export const THEME_CONFIG = {
  storageKey: "hummingbird.theme",
  defaultTheme: "sky",
  options: [
    {
      id: "sky",
      previous: ["sunset", "night"],
      name: "晴海",
      description: "雾蓝海岸，绘本信使",
      scheme: "light",
      colors: {
        "--primary": "#4b7296",
        "--primary-hover": "#3e678d",
        "--primary-end": "#527da4",
        "--header-start": "#f1f5f8",
        "--header-end": "#deedf7",
        "--page": "#f5f8fa",
        "--surface": "#ffffff",
        "--surface-soft": "#f3f5f7",
        "--surface-muted": "#eef2f5",
        "--text": "#24384b",
        "--text-secondary": "#43596c",
        "--muted": "#627181",
        "--line": "#e1e7eb",
        "--border": "#d6dfe7",
        "--chosen": "#dfeaf3",
        "--selected": "#e8eff5",
        "--green": "#338965",
      },
    },
    {
      id: "mint",
      previous: ["forest"],
      name: "薄荷手帐",
      description: "薄荷绿，手绘贴纸",
      scheme: "light",
      colors: {
        "--primary": "#32785e",
        "--primary-hover": "#28654e",
        "--primary-end": "#368261",
        "--header-start": "#f7f5ef",
        "--header-end": "#e4f3eb",
        "--page": "#faf9f5",
        "--surface": "#fffefa",
        "--surface-soft": "#f4f3ee",
        "--surface-muted": "#f2f1ec",
        "--text": "#332f2b",
        "--text-secondary": "#4f4c46",
        "--muted": "#716d64",
        "--line": "#e9e7df",
        "--border": "#dddcd3",
        "--chosen": "#d9efe3",
        "--selected": "#e4f3eb",
        "--green": "#3a9c73",
      },
    },
    {
      id: "tide",
      previous: [],
      name: "月汐",
      description: "月光海湾，星夜信使",
      scheme: "dark",
      colors: {
        "--primary": "#91bfff",
        "--primary-hover": "#acd1ff",
        "--primary-end": "#a9c3ff",
        "--header-start": "#0d1425",
        "--header-end": "#131e33",
        "--page": "#0d162b",
        "--surface": "#131e33",
        "--surface-soft": "#1d2b44",
        "--surface-muted": "#23314e",
        "--text": "#e5edff",
        "--text-secondary": "#bdcce5",
        "--muted": "#9caeca",
        "--line": "#23324b",
        "--border": "#2d3d59",
        "--chosen": "#213960",
        "--selected": "#20375a",
        "--green": "#64d6ad",
      },
    },
  ],
} as const;

export type ThemeId = (typeof THEME_CONFIG.options)[number]["id"];
export function readThemePreference(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_CONFIG.storageKey);
    return THEME_CONFIG.options.find(item =>
      item.id === saved || item.previous.some(id => id === saved)
    )?.id ?? THEME_CONFIG.defaultTheme;
  } catch {
    return THEME_CONFIG.defaultTheme;
  }
}
