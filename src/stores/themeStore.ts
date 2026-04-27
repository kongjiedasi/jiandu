import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  applyTheme,
  syncTauriWindowTheme,
  subscribeSystemTheme,
  THEME_STORAGE_KEY,
  type Theme,
} from "../utils/theme";

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  cycleTheme: () => void;
}

const order: Theme[] = ["light", "dark", "system"];

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: "system",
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
        // rehydrate 完成后应用一次 DOM 主题（与启动期同步应用呼应，幂等）
        if (state) applyTheme(state.theme);
      },
    },
  ),
);

// 订阅系统主题变化：仅当当前模式为 system 时重新应用
let systemUnsub: (() => void) | null = null;
export function initThemeSystemSubscription(): void {
  if (systemUnsub) return;
  systemUnsub = subscribeSystemTheme(() => {
    const { theme } = useThemeStore.getState();
    if (theme === "system") {
      applyTheme("system");
      void syncTauriWindowTheme("system");
    }
  });
}
