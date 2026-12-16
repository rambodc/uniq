import { collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, onSnapshot, type DocumentData } from "firebase/firestore";
import { type WellPricing } from "../core/api";
import { pricingFromWell } from "./pricingFromDoc";
import { previewWells } from "../auth/preview";
import { db } from "../core/firebase";
import { expandWell, isOneDoc, type Expanded } from "./onedoc";
import { loadPlannerWell, plannerReadOnly, plannerRows } from "./plannerReadOnly";

/** One row of the wells list (wellsApp/main/index/{page}.rows), written by the box from the mud man app's mirror. */
export type WellRow = {
  id: string; name: string; lsd: string; licence: string; operator: string; contractor: string; rig: string; status: string;
  province: string; field: string; formation: string; spud: string; released: string; td: number | null; lat: number | null; lon: number | null;
  reports: number; firstReport: string; lastReport: string; source: string;
};
export type IndexMeta = { version: string; builtAt: string; count: number; pages: number; counts?: Record<string, number>; lastDailyAt?: string };
export type Segment = "active" | "all" | "completed" | "removed";
export type DocMap = Record<string, DocumentData>;
export type DetailRequest = { status: "pending" | "working" | "done" | "error"; error?: string | null; doneAt?: string; requestedAt?: string };

const root = () => doc(db, "wellsApp", "main");

export function segmentOf(status: string): Exclude<Segment, "all"> | "other" {
  const s = status.toLowerCase();
  if (s.startsWith("active")) return "active";
  if (s.startsWith("removed")) return "removed";
  if (s.startsWith("completed")) return "completed";
  return "other";
}
export function inSegment(row: WellRow, segment: Segment) {
  const s = segmentOf(row.status);
  if (segment === "all") return s !== "removed";
  return s === segment;
}

let indexCache: { version: string; meta: IndexMeta; rows: WellRow[] } | null = null;
/** The list already in memory, so a returning list page renders its rows on the first frame (no "Loading wells…"). */
export function cachedIndex(): { meta: IndexMeta; rows: WellRow[] } | null {
  return indexCache ? { meta: indexCache.meta, rows: indexCache.rows } : null;
}
/** Give a Firestore call a deadline, so a stalled connection (iOS Safari can leave a stream hanging) turns into an error that can be retried. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("Timed out"), { code: "deadline-exceeded" })), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}
/** Run a load up to `tries` times, waiting a little longer between tries. */
export async function retried<T>(run: () => Promise<T>, tries = 3, waitMs = 1200): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); } catch (error) {
      if (attempt >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, waitMs * attempt));
    }
  }
}
/** The list must be (nearly) all there. The server read throws when the connection is down (the default read would quietly
 *  return what is cached, which is nothing). A missing page is caught by the row count, so a short or empty answer is an error too
 *  and is never kept as "the list". */
export function checkIndexPages(rows: number, meta: IndexMeta) {
  const want = Number(meta.count) || 0;
  if (rows === 0 || (want > 0 && rows < want * 0.97)) throw Object.assign(new Error(`Got ${rows} of ${want} wells`), { code: "unavailable" });
}
let indexLoad: Promise<{ meta: IndexMeta | null; rows: WellRow[] }> | null = null;
/** The whole list (about 6,200 wells in 8 pages). Kept in memory for the session and reloaded only when meta/index changes.
 *  Each read has a deadline and is retried; a failed or incomplete read throws instead of returning an empty list. */
export function loadIndex(): Promise<{ meta: IndexMeta | null; rows: WellRow[] }> {
  if (!indexLoad) {
    indexLoad = (async () => {
      if (plannerReadOnly()) return { meta: null, rows: await plannerRows() };
      const pv = previewWells();
      if (pv) return { meta: pv.meta as IndexMeta, rows: pv.rows as WellRow[] };
      const metaSnap = await retried(() => withTimeout(getDocFromServer(doc(root(), "meta", "index")), 15_000));
      const meta = metaSnap.exists() ? (metaSnap.data() as IndexMeta) : null;
      if (!meta) return { meta: null, rows: [] };
      if (indexCache && indexCache.version === meta.version) return { meta, rows: indexCache.rows };
      const rows = await retried(async () => {
        const pages = await withTimeout(getDocsFromServer(collection(root(), "index")), 45_000);
        const list = pages.docs.sort((a, b) => a.id.localeCompare(b.id)).flatMap((page) => (page.data().rows || []) as WellRow[]);
        checkIndexPages(list.length, meta);
        return list;
      });
      indexCache = { version: meta.version, meta, rows };
      return { meta, rows };
    })();
    indexLoad.then(() => { indexLoad = null; }, () => { indexLoad = null; });
  }
  return indexLoad;
}
type Loaded = { root: DocumentData | null; packed: Expanded | null };
/** Latest load per well. New layout: the whole well is one doc (plus a rare __part2/3), read once and served to every tab and
 *  report page from memory. Wells not migrated yet still read the old subcollections. */
const wellLoads = new Map<string, Promise<Loaded>>();
function fetchWell(id: string): Promise<Loaded> {
  const promise = (async (): Promise<Loaded> => {
    if (plannerReadOnly()) {
      const w = await loadPlannerWell(id);
      if (!w.found || !w.main) return { root: null, packed: null };
      if (!isOneDoc(w.main)) return { root: { id, ...w.main }, packed: null };
      const packed = expandWell(w.main, w.parts || []);
      return { root: { id, ...packed.root }, packed };
    }
    const pv = previewWells();
    if (pv) {
      const w = pv.wells[id];
      if (!w) return { root: null, packed: null };
      if (!isOneDoc(w.main)) return { root: { id, ...w.main }, packed: null };
      const packed = expandWell(w.main, w.parts || []);
      return { root: { id, ...packed.root }, packed };
    }
    const snap = await getDoc(doc(root(), "wells", id));
    if (!snap.exists()) return { root: null, packed: null };
    const data = snap.data();
    if (!isOneDoc(data)) return { root: { id: snap.id, ...data }, packed: null };
    const partIds = Array.isArray(data.xParts) ? (data.xParts as string[]) : [];
    const parts = await Promise.all(partIds.map((partId) => getDoc(doc(root(), "wells", partId))));
    const packed = expandWell(data, parts.map((part) => part.data() || {}));
    return { root: { id: snap.id, ...packed.root }, packed };
  })();
  wellLoads.set(id, promise);
  if (wellLoads.size > 12) wellLoads.delete(wellLoads.keys().next().value as string);
  promise.catch(() => { if (wellLoads.get(id) === promise) wellLoads.delete(id); });
  return promise;
}
const loaded = (id: string) => wellLoads.get(id) || fetchWell(id);
export async function loadWell(id: string): Promise<DocumentData | null> {
  return (await fetchWell(id)).root;
}
/** The well's AER/Petrinex doc (wellsApp/main/wells/{id}/aer/data), written monthly by the box; null when the well has none. */
export async function loadWellAer(wellId: string): Promise<DocumentData | null> {
  if (plannerReadOnly()) return (await loadPlannerWell(wellId)).aer ?? null;
  const pv = previewWells();
  if (pv) return pv.wells[wellId]?.aer ?? null;
  const snap = await getDoc(doc(root(), "wells", wellId, "aer", "data"));
  return snap.exists() ? snap.data() : null;
}
export async function loadGroup(wellId: string, group: string): Promise<DocMap> {
  const { packed } = await loaded(wellId).catch(() => ({ packed: null }) as { packed: Expanded | null });
  if (packed) return packed.groups[group] || {};
  const snap = await getDocs(collection(root(), "wells", wellId, group));
  return Object.fromEntries(snap.docs.map((item) => [item.id, item.data()]));
}
export async function loadReport(wellId: string, reportId: string): Promise<{ report: DocumentData | null; inventory: DocMap }> {
  const { packed } = await loaded(wellId).catch(() => ({ packed: null }) as { packed: Expanded | null });
  if (packed) return { report: packed.reports[reportId] || null, inventory: packed.inventory[reportId] || {} };
  const [reportSnap, inventorySnap] = await Promise.all([
    getDoc(doc(root(), "wells", wellId, "reports", reportId)),
    getDocs(collection(root(), "wells", wellId, "reports", reportId, "inventory")),
  ]);
  return { report: reportSnap.exists() ? reportSnap.data() : null, inventory: Object.fromEntries(inventorySnap.docs.map((item) => [item.id, item.data()])) };
}
/** Per-report inventory for every report (one-doc wells only, where it is already in memory); null on the old layout. */
export async function loadInventories(wellId: string): Promise<Record<string, DocMap> | null> {
  const { packed } = await loaded(wellId).catch(() => ({ packed: null }) as { packed: Expanded | null });
  return packed ? packed.inventory : null;
}
/** This well's own prices (its mud man price list, per-report costs, service charges, Cost Summary PDFs), read from the well doc that is
 *  already in memory: no second read and no callable. The caller (useWellPricing) only asks when this person's Show pricing is on.
 *  null when the well has no prices in its doc yet or on any error: the page then shows no prices (it never falls back to the shared
 *  Inventory Bot list, which can differ from the well's own price list). */
export function loadWellPricing(wellId: string): Promise<WellPricing | null> {
  if (plannerReadOnly()) return loaded(wellId).then(({ packed }) => pricingFromWell(packed)).catch(() => null);
  const pv = previewWells();
  if (pv) return Promise.resolve((pv.pricing?.[wellId] as WellPricing | undefined) ?? null);
  return loaded(wellId).then(({ packed }) => pricingFromWell(packed)).catch(() => null);
}
export function watchRequest(wellId: string, onChange: (request: DetailRequest | null) => void) {
  if (previewWells() || plannerReadOnly()) { onChange(null); return () => {}; }
  return onSnapshot(doc(root(), "requests", wellId), (snap) => onChange(snap.exists() ? (snap.data() as DetailRequest) : null), () => onChange(null));
}

export function asList<T = DocumentData>(value: unknown): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item != null) as T[];
  if (typeof value === "object") {
    return Object.keys(value as object).sort((a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b))).map((key) => (value as Record<string, T>)[key]).filter((item) => item != null);
  }
  return [];
}
export function grouped(value: unknown, digits = 2) {
  if (typeof value === "string" && /[%a-z]/i.test(value)) return value;
  const number = Number(value);
  if (value == null || value === "" || !Number.isFinite(number)) return value == null || value === "" ? "—" : String(value);
  return new Intl.NumberFormat("en-CA", { maximumFractionDigits: digits }).format(number);
}
/** Staff ids in the copy replace @ and . so they can be map keys. */
export function prettyEmail(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text || text.includes("@")) return text;
  const at = text.indexOf("at");
  if (at <= 0) return text;
  return `${text.slice(0, at)}@${text.slice(at + 2).replaceAll("dot", ".")}`;
}
export function dayLabel(value: unknown) {
  const text = String(value ?? "");
  const iso = text.match(/\d{4}-\d{2}-\d{2}/);
  if (!iso) return text ? text.slice(0, 24) : "—";
  const parsed = new Date(`${iso[0]}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso[0];
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export function whenLabel(value?: string) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function nearestOurs(rows: WellRow[], from: WellRow, count = 10) {
  if (from.lat == null || from.lon == null) return [];
  const origin = { lat: from.lat, lon: from.lon };
  return rows.filter((row) => row.id !== from.id && row.lat != null && row.lon != null)
    .map((row) => ({ row, km: km(origin, { lat: row.lat as number, lon: row.lon as number }) }))
    .sort((a, b) => a.km - b.km).slice(0, count);
}
/** Search across the list fields. Every word must match somewhere. */
export function matches(row: WellRow, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${row.name} ${row.lsd} ${row.licence} ${row.operator} ${row.contractor} ${row.rig} ${row.field} ${row.formation} ${row.province} ${row.status}`.toLowerCase();
  return words.every((word) => hay.includes(word));
}
