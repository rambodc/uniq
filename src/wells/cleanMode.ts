import { useCallback, useEffect, useMemo, useState } from "react";
import { cleanModel } from "./cleanTrajectory";
import type { OverviewModel } from "./overview/model";

export type CleanMode = "clean" | "reported";
const KEY = "uniqenergy-wells-clean-mode";
const EVENT = "uniqenergy-wells-clean-mode";

function read(): CleanMode {
  try { return localStorage.getItem(KEY) === "reported" ? "reported" : "clean"; } catch { return "clean"; }
}

/** Clean (default) or Reported, remembered per user in this browser. Every switch on the page stays in step. */
export function useCleanMode(): [CleanMode, (m: CleanMode) => void] {
  const [mode, setMode] = useState<CleanMode>(read);
  useEffect(() => {
    const sync = () => setMode(read());
    window.addEventListener(EVENT, sync); window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const set = useCallback((m: CleanMode) => { try { localStorage.setItem(KEY, m); } catch { /* private mode */ } setMode(m); window.dispatchEvent(new Event(EVENT)); }, []);
  return [mode, set];
}

/** The model to draw: the cleaned copy in Clean mode, the reported model unchanged in Reported mode. */
export function useCleanView(model: OverviewModel | null) {
  const [mode, setMode] = useCleanMode();
  const clean = useMemo(() => (model ? cleanModel(model) : null), [model]);
  const shown = model && mode === "clean" && clean ? clean.model : model;
  return { mode, setMode, shown, note: clean?.note ?? "" };
}
