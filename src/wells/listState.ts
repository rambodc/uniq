/** Small per-person Wells preferences kept in sessionStorage until log out (the Documents tab's file-type filter).
 *  The map's own spot (tab, search, filters, picked well, camera) is in ./home/state (URL + sessionStorage). */
import { clearRestorable } from "../portal/useRestorableView";
import { resetRecent } from "./recent/recent";
import { HOME_KEY } from "./home/state";
import { clearIndexMemoryCache } from "./data";
import { clearGeoMemoryCache } from "./geo";
import { clearWellsCache } from "./wellsCache";

export type DocsType = "all" | "mud" | "tickets" | "files";
export type WellsListState = { docsType: DocsType };

const KEY = "uniqenergy-wells-list";
const DOCS_TYPES: DocsType[] = ["all", "mud", "tickets", "files"];

function normalizeDocsType(raw: unknown): DocsType | null {
  if (raw === "pdfs" || raw === "pdfsAutoReportSubmitted") return "mud";
  if (raw === "wellphotos") return "files";
  return DOCS_TYPES.includes(raw as DocsType) ? (raw as DocsType) : null;
}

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
  const normalized = normalizeDocsType(saved.docsType);
  return normalized ? { docsType: normalized } : {};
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
  clearIndexMemoryCache();
  clearGeoMemoryCache();
  void clearWellsCache();
}
