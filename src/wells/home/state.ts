/** The Wells map's restorable state: tab, search, filters, picked well and camera. Lives in the URL (shareable, refresh-safe)
 *  and in sessionStorage (so /wells from the dashboard, or Close on a well, comes back to the same spot). */
import { readRestorable, writeRestorable } from "../../portal/useRestorableView";

export type MapSeg = "all" | "active" | "recent";
export type HomeState = { seg: MapSeg; q: string; op: string; ctr: string; sel: string; /** right panel tab other than Overview ("" = Overview) */ pt: string; c: [number, number] | null; z: number | null };
export const HOME_KEY = "wells.map";
export const DEFAULT_STATE: HomeState = { seg: "all", q: "", op: "", ctr: "", sel: "", pt: "", c: null, z: null };

const SEGS: MapSeg[] = ["all", "active", "recent"];
/** Old list links: ?seg=removed or ?seg=completed, ?view=list, ?prov=, ?sort=, ?full=1 all land on the map with the closest tab (All Wells). */
export function segOf(value: string | null | undefined): MapSeg | null {
  if (!value) return null;
  if ((SEGS as string[]).includes(value)) return value as MapSeg;
  if (value === "removed" || value === "completed") return "all";
  return null;
}
function camera(c: string | null, z: string | null): Pick<HomeState, "c" | "z"> {
  const parts = (c || "").split(",").map(Number);
  const zoom = Number(z);
  if (parts.length !== 2 || !parts.every(Number.isFinite) || !Number.isFinite(zoom) || z === null || z === "") return { c: null, z: null };
  if (Math.abs(parts[0]) > 180 || Math.abs(parts[1]) > 85 || zoom < 1 || zoom > 20) return { c: null, z: null };
  return { c: [parts[0], parts[1]], z: zoom };
}
/** State from a URL query, or null when the URL says nothing about the map (plain /wells). */
export function fromSearch(search: string): HomeState | null {
  const p = new URLSearchParams(search);
  const known = ["seg", "q", "op", "ctr", "sel", "pt", "c", "z"].some((k) => p.has(k));
  if (!known) return null;
  return { seg: segOf(p.get("seg")) || "all", q: p.get("q") || "", op: p.get("op") || "", ctr: p.get("ctr") || "", sel: p.get("sel") || "", pt: /^[a-z0-9]{2,12}$/.test(p.get("pt") || "") ? (p.get("pt") as string) : "", ...camera(p.get("c"), p.get("z")) };
}
export function toSearch(s: HomeState): string {
  const p = new URLSearchParams();
  if (s.seg !== "all") p.set("seg", s.seg);
  for (const k of ["q", "op", "ctr", "sel", "pt"] as const) if (s[k]) p.set(k, s[k]);
  if (s.c && s.z != null) { p.set("c", `${s.c[0].toFixed(6)},${s.c[1].toFixed(6)}`); p.set("z", s.z.toFixed(4)); }
  return p.toString();
}
export function readSaved(): HomeState | null {
  const v = readRestorable<Record<string, string>>(HOME_KEY);
  return v && typeof v.search === "string" ? fromSearch(v.search) : null;
}
export function saveState(s: HomeState) { writeRestorable(HOME_KEY, { search: toSearch(s) }); }
export function sameFilters(a: HomeState, b: HomeState) {
  return a.seg === b.seg && a.q === b.q && a.op === b.op && a.ctr === b.ctr && a.sel === b.sel;
}
/** First state: the URL, else what was saved this session, else defaults. Old list-only keys are dropped. */
export function initialState(search: string): HomeState {
  return fromSearch(search) || readSaved() || DEFAULT_STATE;
}
