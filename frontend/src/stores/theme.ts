import { create } from "zustand";
type Theme = "dark" | "light";
export const useTheme = create<{ theme: Theme; toggle(): void }>((set, get) => ({
  theme: (document.documentElement.dataset.theme as Theme) || "dark",
  toggle() { const theme = get().theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = theme; try { localStorage.setItem("pz-theme", theme); } catch { /* private mode */ } set({ theme }); },
}));
