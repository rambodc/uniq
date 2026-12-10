import type { Segment } from "./data";

/** The Wells list's spot (tab, search, province, sort, how many rows are shown, scroll) kept in sessionStorage until the person logs out. */
export type DocsType = "all" | "pdfs" | "pdfsAutoReportSubmitted" | "tickets" | "wellphotos";
export type WellsListState = { seg: Segment; q: string; prov: string; sort: string; limit: number; scrollY: number; docsType: DocsType; view: "map" | "list"; op: string; ctr: string };

const KEY = "uniqenergy-wells-list";
const SEGMENTS: Segment[] = ["active", "all", "completed", "removed"];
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
  const out: Partial<WellsListState> = {};
  if (SEGMENTS.includes(saved.seg as Segment)) out.seg = saved.seg as Segment;
  if (typeof saved.q === "string") out.q = saved.q;
  if (typeof saved.prov === "string") out.prov = saved.prov;
  if (typeof saved.sort === "string") out.sort = saved.sort;
  if (typeof saved.limit === "number" && saved.limit > 0) out.limit = saved.limit;
  if (typeof saved.scrollY === "number" && saved.scrollY >= 0) out.scrollY = saved.scrollY;
  if (DOCS_TYPES.includes(saved.docsType as DocsType)) out.docsType = saved.docsType as DocsType;
  if (saved.view === "map" || saved.view === "list") out.view = saved.view;
  if (typeof saved.op === "string") out.op = saved.op;
  if (typeof saved.ctr === "string") out.ctr = saved.ctr;
  return out;
}

export function saveWellsListState(uid: string | undefined, patch: Partial<WellsListState>) {
  if (!uid) return;
  const all = readAll();
  all[uid] = { ...(all[uid] || {}), ...patch };
  writeAll(all);
}

export function clearWellsListState() {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}
