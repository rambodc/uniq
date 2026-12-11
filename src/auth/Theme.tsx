import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { resolveTheme, THEME_STORAGE_KEY, type PortalTheme } from "./theme";

/** What the person picked: light, dark, or match the device ("system" = nothing saved). */
export type ThemeChoice = PortalTheme | "system";
type ThemeState = { theme: PortalTheme; choice: ThemeChoice; toggle: () => void; choose: (choice: ThemeChoice) => void };
const ThemeContext = createContext<ThemeState | null>(null);

function readStored() {
  try { return globalThis.localStorage?.getItem(THEME_STORAGE_KEY) ?? null; } catch { return null; }
}
function systemIsDark() {
  try { return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches === true; } catch { return true; }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<string | null>(readStored);
  const [systemDark, setSystemDark] = useState(systemIsDark);
  useEffect(() => {
    const media = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const sync = () => setSystemDark(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const theme = resolveTheme(stored, systemDark);
  const choice: ThemeChoice = stored === "light" || stored === "dark" ? stored : "system";
  const value = useMemo<ThemeState>(() => {
    const choose = (next: ThemeChoice) => {
      try { if (next === "system") globalThis.localStorage?.removeItem(THEME_STORAGE_KEY); else globalThis.localStorage?.setItem(THEME_STORAGE_KEY, next); } catch { /* private mode */ }
      setStored(next === "system" ? null : next);
    };
    return { theme, choice, choose, toggle: () => choose(theme === "dark" ? "light" : "dark") };
  }, [theme, choice]);
  return <ThemeContext.Provider value={value}><div className="portal-root" data-theme={theme}>{children}</div></ThemeContext.Provider>;
}

/** The theme choice and its setter (Profile → Appearance). */
export function useThemeChoice() {
  const state = useContext(ThemeContext);
  return { choice: state?.choice ?? "system", choose: state?.choose ?? (() => undefined) };
}

/** The current portal theme (dark when there is no provider). */
export function usePortalTheme(): PortalTheme {
  return useContext(ThemeContext)?.theme ?? "dark";
}

export function ThemeToggle() {
  const theme = useContext(ThemeContext);
  if (!theme) return null;
  const next = theme.theme === "dark" ? "light" : "dark";
  const Icon = theme.theme === "dark" ? Sun : Moon;
  return <button type="button" className="portal-theme" onClick={theme.toggle} aria-label={`Switch to ${next} theme`}><Icon size={18} aria-hidden="true" /></button>;
}
