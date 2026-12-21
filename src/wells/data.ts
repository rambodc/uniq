import { collection, doc, getDoc, getDocFromServer, getDocs, onSnapshot, type DocumentData } from "firebase/firestore";
import { getBlob, ref } from "firebase/storage";
import { type WellPricing } from "../core/api";
import { pricingFromWell } from "./pricingFromDoc";
import { previewWells } from "../auth/preview";
import { db, storage } from "../core/firebase";
import { expandWell, isOneDoc, type Expanded } from "./onedoc";
import { loadPlannerWell, plannerReadOnly, plannerRows } from "./plannerReadOnly";
import { readCachedBundle, writeCachedBundle } from "./wellsCache";

/** One row of the wells list (compact gzipped JSON bundle in Firebase Storage), written by the box from the mud man app's mirror. */
export type WellRow = {
  id: string; name: string; lsd: string; licence: string; operator: string; contractor: string; rig: string; status: string;
  province: string; field: string; formation: string; spud: string; released: string; td: number | null; lat: number | null; lon: number | null;
  reports: number; firstReport: string; lastReport: string; source: string;
};
export type IndexMeta = {
  version: string;
  builtAt: string;
  count: number;
  counts?: Record<string, number>;
  lastDailyAt?: string;
  activePath?: string;
  indexPath?: string;
  geoVersion?: string;
  geoPath?: string;
};
export type IndexSnapshot = { meta: IndexMeta | null; rows: WellRow[]; partial: boolean; fromCache: boolean };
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

/** Give an async call a deadline, so a stalled mobile connection turns into an error that can be retried. */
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

function isWellRowArray(value: unknown): value is WellRow[] {
  return Array.isArray(value) && value.length > 0 && typeof (value[0] as WellRow | undefined)?.id === "string";
}

/** Fetches and parses a gzipped JSON bundle from authenticated Firebase Storage.
 *  Browsers transparently decompress Content-Encoding: gzip over HTTPS. */
export async function fetchJsonBundle<T>(path: string, timeoutMs = 25_000): Promise<T> {
  if (!path) throw Object.assign(new Error("Missing bundle path"), { code: "unavailable" });
  return retried(async () => {
    const blob = await withTimeout(getBlob(ref(storage, path)), timeoutMs);
    const text = await blob.text();
    return JSON.parse(text) as T;
  }, 3, 900);
}

/** Reads the tiny (<1 KB) wellsApp/main/meta/index document from the server to check the latest bundle versions. */
export async function loadIndexMeta(): Promise<IndexMeta | null> {
  const snap = await retried(() => withTimeout(getDocFromServer(doc(root(), "meta", "index")), 10_000), 2, 800);
  return snap.exists() ? (snap.data() as IndexMeta) : null;
}

let indexLoad: Promise<{ meta: IndexMeta | null; rows: WellRow[] }> | null = null;
const progressListeners = new Set<(snap: IndexSnapshot) => void>();

function emitProgress(snap: IndexSnapshot) {
  for (const fn of progressListeners) {
    try { fn(snap); } catch { /* ignore listener errors */ }
  }
}

/** Loads the wells list with IndexedDB caching + active-wells-first cold load:
 *  - Warm visit (memory or IndexedDB hit): emits cached full list immediately (<50ms), then checks meta/index in the
 *    background and seamlessly fetches + saves the new index bundle only if meta.version changed.
 *  - Cold visit (empty cache / post-logout): fetches meta/index (<1 KB), then starts active (~5 KB) and full (~350 KB)
 *    bundles in parallel — emitting active wells immediately as soon as they arrive, then hydrating the full list and saving to IndexedDB. */
export function loadIndex(onProgress?: (snap: IndexSnapshot) => void): Promise<{ meta: IndexMeta | null; rows: WellRow[] }> {
  if (onProgress) progressListeners.add(onProgress);
  if (!indexLoad) {
    indexLoad = (async () => {
      if (plannerReadOnly()) {
        const rows = await plannerRows();
        emitProgress({ meta: null, rows, partial: false, fromCache: false });
        return { meta: null, rows };
      }
      const pv = previewWells();
      if (pv) {
        const meta = pv.meta as IndexMeta;
        const rows = pv.rows as WellRow[];
        emitProgress({ meta, rows, partial: false, fromCache: false });
        return { meta, rows };
      }

      // 1. Check in-memory or IndexedDB cache for instant warm paint
      let warm: { version: string; meta: IndexMeta | null; rows: WellRow[] } | null = indexCache
        ? { version: indexCache.version, meta: indexCache.meta, rows: indexCache.rows }
        : null;
      if (!warm) {
        const cached = await readCachedBundle<WellRow[], IndexMeta>("index", isWellRowArray);
        if (cached) {
          const warmMeta: IndexMeta = cached.meta || { version: cached.version, builtAt: "", count: cached.data.length };
          indexCache = { version: cached.version, meta: warmMeta, rows: cached.data };
          warm = { version: cached.version, meta: warmMeta, rows: cached.data };
        }
      }
      if (warm) {
        emitProgress({ meta: warm.meta, rows: warm.rows, partial: false, fromCache: true });
      }

      // 2. Check meta/index from server for latest version
      let meta: IndexMeta | null = null;
      try {
        meta = await loadIndexMeta();
      } catch (err) {
        // Offline or transient failure: if we have a valid cached list, keep serving it cleanly
        if (warm) return { meta: warm.meta, rows: warm.rows };
        throw err;
      }
      if (!meta) return warm ? { meta: warm.meta, rows: warm.rows } : { meta: null, rows: [] };

      // 3. Cache hit with matching version — nothing to download!
      if (warm && warm.version === meta.version) {
        indexCache = { version: meta.version, meta, rows: warm.rows };
        return { meta, rows: warm.rows };
      }

      // 4. Cold visit (no warm cache) -> fetch tiny active bundle + full index bundle in parallel
      if (!warm && meta.activePath && meta.indexPath) {
        let fullDone = false;
        const activePromise = fetchJsonBundle<WellRow[]>(meta.activePath, 15_000)
          .then((activeRows) => {
            if (!fullDone && Array.isArray(activeRows) && activeRows.length > 0) {
              emitProgress({ meta, rows: activeRows, partial: true, fromCache: false });
            }
          })
          .catch(() => { /* active-first is purely a fast-path; full bundle will still resolve */ });
        const fullRows = await fetchJsonBundle<WellRow[]>(meta.indexPath, 30_000);
        fullDone = true;
        void activePromise;
        if (!isWellRowArray(fullRows)) throw Object.assign(new Error("Empty wells index bundle"), { code: "unavailable" });
        indexCache = { version: meta.version, meta, rows: fullRows };
        await writeCachedBundle("index", { version: meta.version, meta, data: fullRows });
        emitProgress({ meta, rows: fullRows, partial: false, fromCache: false });
        return { meta, rows: fullRows };
      }

      // 5. Warm visit with newer version (or no activePath) -> fetch full index bundle and overwrite cache atomically
      const fullRows = await fetchJsonBundle<WellRow[]>(meta.indexPath || "", 30_000);
      if (!isWellRowArray(fullRows)) throw Object.assign(new Error("Empty wells index bundle"), { code: "unavailable" });
      indexCache = { version: meta.version, meta, rows: fullRows };
      await writeCachedBundle("index", { version: meta.version, meta, data: fullRows });
      emitProgress({ meta, rows: fullRows, partial: false, fromCache: false });
      return { meta, rows: fullRows };
    })();
    indexLoad.finally(() => {
      indexLoad = null;
      progressListeners.clear();
    });
  } else if (onProgress && indexCache) {
    // Another caller already started loading and we have warm data ready: deliver it immediately
    onProgress({ meta: indexCache.meta, rows: indexCache.rows, partial: false, fromCache: true });
  }
  return indexLoad;
}

/** Clears in-memory index and well caches (called on logout). */
export function clearIndexMemoryCache() {
  indexCache = null;
  indexLoad = null;
  progressListeners.clear();
  wellLoads.clear();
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
