/** Small per-person Wells preferences kept in sessionStorage until log out (the Documents tab's file-type filter).
 *  The map's own spot (tab, search, filters, picked well, camera) is in ./home/state (URL + sessionStorage). */
import { clearRestorable } from "../portal/useRestorableView";
import { resetRecent } from "./recent/recent";
import { HOME_KEY } from "./home/state";

export type DocsType = "all" | "pdfs" | "pdfsAutoReportSubmitted" | "tickets" | "wellphotos";
export type WellsListState = { docsType: DocsType };

const KEY = "uniqenergy-wells-list";
const DOCS_TYPES: DocsType[] = ["all", "pdfs", "pdfsAutoReportSubmitted", "tickets", "wellphotos"];

function readAll(): Record<string, Partial<WellsListState>> {
  try { return JSON.parse(sessionStorage.getItem(KEY) || "{}") as Record<string, Partial<WellsListState>>; } catch { return {}; }
}
function writeAll(value: Record<string, Partial<WellsListState>>) {
  try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* private mode */ }
}
export function readWellsListState(uid: string | undefined): Partial<WellsListState> | null {
  if (!uid) return null;
  const saved = readAll()[uid];
  if (!saved || typeof saved !== "object") return null;
  return DOCS_TYPES.includes(saved.docsType as DocsType) ? { docsType: saved.docsType as DocsType } : {};
}
export function saveWellsListState(uid: string | undefined, patch: Partial<WellsListState>) {
  if (!uid) return;
  const all = readAll();
  all[uid] = { ...(all[uid] || {}), ...patch };
  writeAll(all);
}
/** Log out: forget the Wells spot, the map state, the Close origin and the Recently viewed cache on this device. */
export function clearWellsListState() {
  try { sessionStorage.removeItem(KEY); sessionStorage.removeItem("uniqenergy.tempOrigin"); } catch { /* private mode */ }
  clearRestorable(HOME_KEY);
  resetRecent();
}
