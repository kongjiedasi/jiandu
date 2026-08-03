import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  applyTheme,
  syncTauriWindowTheme,
  THEME_STORAGE_KEY,
  type Theme,
} from "../utils/theme";

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  cycleTheme: () => void;
}

const order: Theme[] = ["light", "dark"];

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: "light",
      setTheme: (theme) => {
        set({ theme });
        applyTheme(theme);
        void syncTauriWindowTheme(theme);
      },
      cycleTheme: () => {
        const cur = get().theme;
        const next = order[(order.indexOf(cur) + 1) % order.length];
        set({ theme: next });
        applyTheme(next);
        void syncTauriWindowTheme(next);
      },
    }),
    {
      name: THEME_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (state) applyTheme(state.theme);
      },
    },
  ),
);
