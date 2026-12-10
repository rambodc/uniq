/** Keep a view's state across a temporary page open/close: URL + sessionStorage.
 *  Other mini apps can reuse this with their own key (e.g. "inventory.board"). */
import { useCallback, useEffect, useMemo, useRef } from "react";

export type RestorableBag = Record<string, string | number | boolean | null | undefined>;

const storageKey = (key: string) => `uniqenergy.restore.${key}`;

export function readRestorable<T extends RestorableBag>(key: string): Partial<T> | null {
  try {
    const raw = sessionStorage.getItem(storageKey(key));
    return raw ? JSON.parse(raw) as Partial<T> : null;
  } catch { return null; }
}

export function writeRestorable(key: string, value: RestorableBag) {
  try { sessionStorage.setItem(storageKey(key), JSON.stringify(value)); } catch { /* private mode */ }
}

export function clearRestorable(key: string) {
  try { sessionStorage.removeItem(storageKey(key)); } catch { /* private mode */ }
}

/** Snapshot of a MapLibre canvas for the Close chip's thumbnail ring. Returns a data URL, or "". */
export function captureMapThumb(canvas: HTMLCanvasElement | null | undefined, size = 96): string {
  if (!canvas || !canvas.width) return "";
  try {
    const out = document.createElement("canvas"); out.width = size; out.height = size;
    const ctx = out.getContext("2d"); if (!ctx) return "";
    const s = Math.min(canvas.width, canvas.height);
    const sx = (canvas.width - s) / 2, sy = (canvas.height - s) / 2;
    ctx.drawImage(canvas, sx, sy, s, s, 0, 0, size, size);
    return out.toDataURL("image/jpeg", 0.7);
  } catch { return ""; }
}

/** The temporary-open origin: where Close returns, and the thumbnail shown in the Close chip. */
export type TempOrigin = { to: string; label: string; thumb?: string; key: string };

const ORIGIN_KEY = "uniqenergy.tempOrigin";

export function pushTempOrigin(origin: TempOrigin) {
  try { sessionStorage.setItem(ORIGIN_KEY, JSON.stringify(origin)); } catch { /* private mode */ }
}

export function peekTempOrigin(): TempOrigin | null {
  try {
    const raw = sessionStorage.getItem(ORIGIN_KEY);
    return raw ? JSON.parse(raw) as TempOrigin : null;
  } catch { return null; }
}

export function popTempOrigin(): TempOrigin | null {
  const o = peekTempOrigin();
  try { sessionStorage.removeItem(ORIGIN_KEY); } catch { /* private mode */ }
  return o;
}

/** Merge URL search params with a saved restorable bag. URL wins for keys it sets. */
export function mergeRestorable<T extends RestorableBag>(key: string, fromUrl: Partial<T>, defaults: T): T {
  const saved = readRestorable<T>(key) || {};
  return { ...defaults, ...saved, ...Object.fromEntries(Object.entries(fromUrl).filter(([, v]) => v !== undefined && v !== null && v !== "")) } as T;
}

/** Hook: keep a bag of state in sync with sessionStorage under `key`. */
export function useRestorableView<T extends RestorableBag>(key: string, initial: T) {
  const state = useRef(initial);
  useEffect(() => { state.current = initial; });
  const save = useCallback((patch?: Partial<T>) => {
    const next = { ...state.current, ...patch } as T;
    state.current = next;
    writeRestorable(key, next);
    return next;
  }, [key]);
  const clear = useCallback(() => clearRestorable(key), [key]);
  return useMemo(() => ({ save, clear, key }), [save, clear, key]);
}
