/** Well Planner read-only well view (people with Well Planner but not the Wells mini app).
 *  While a read-only WellView is mounted, the Wells data loaders (data.ts, geo.ts) read from the Well Planner server function
 *  wpPlannerWell instead of Firestore, which those people cannot read. Wells itself never turns this on. */
import { httpsCallable } from "firebase/functions";
import type { DocumentData } from "firebase/firestore";
import { functions } from "../core/firebase";
import type { WellRow } from "./data";

export type PlannerWellData = { found: boolean; id: string; main?: DocumentData; parts?: DocumentData[]; aer?: DocumentData | null; rows?: WellRow[]; geo?: { wells?: unknown }[]; showPricing?: boolean };

let current = "";
let rowsCache: Promise<WellRow[]> | null = null;
let geoCache: Promise<{ wells?: unknown }[]> | null = null;
const cache = new Map<string, Promise<PlannerWellData>>();

export function loadPlannerWell(id: string): Promise<PlannerWellData> {
  let p = cache.get(id);
  if (!p) {
    p = httpsCallable<{ id: string }, PlannerWellData>(functions, "wpPlannerWell", { timeout: 60_000 })({ id }).then((r) => r.data);
    cache.set(id, p);
    if (cache.size > 12) cache.delete(cache.keys().next().value as string);
    p.catch(() => cache.delete(id));
  }
  return p;
}
/** Turn the read-only source on for this well. */
export function startPlannerWellSource(id: string) { current = id; }
export function stopPlannerWellSource(id: string) { if (current === id) current = ""; }
export const plannerReadOnly = () => current !== "";
export function plannerRows(): Promise<WellRow[]> {
  if (!rowsCache) {
    rowsCache = loadPlannerWell(current).then((d) => d.rows || []);
    rowsCache.catch(() => { rowsCache = null; });
  }
  return rowsCache;
}
export function plannerGeo(): Promise<{ wells?: unknown }[]> {
  if (!geoCache) {
    geoCache = loadPlannerWell(current).then((d) => d.geo || []);
    geoCache.catch(() => { geoCache = null; });
  }
  return geoCache;
}
