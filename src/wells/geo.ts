/** Map-first Wells page: where each well sits, and its wellbore legs from the box's precomputed geo docs
 *  (compact gzipped Storage bundle wellsApp/bundles/geo-<version>.json.gz, cached in IndexedDB). */
import { fetchJsonBundle, loadIndexMeta, type IndexMeta } from "./data";
import { readCachedBundle, writeCachedBundle } from "./wellsCache";
import type { WellRow } from "./data";
import { plannerGeo, plannerReadOnly } from "./plannerReadOnly";

export type GeoLeg = { i: number; md: number | null; pts: [number, number][] };
export type GeoIndex = Map<string, GeoLeg[]>;
export type StatusKey = "active" | "paused" | "completed" | "other";

export const STATUS_COLORS: Record<StatusKey, string> = { active: "#1ce7be", paused: "#f5b942", completed: "#6f8dff", other: "#94a3b8" };
export const STATUS_LABELS: Record<StatusKey, string> = { active: "Active", paused: "Paused", completed: "Completed", other: "Other" };
export function statusKey(status: string): StatusKey {
  const s = status.toLowerCase();
  if (s.startsWith("active")) return s === "active" ? "active" : "paused";
  if (s.startsWith("completed")) return "completed";
  return "other";
}

/** Wells whose copied coordinates are known to be wrong in the mud man app (kept off the map; the source is read-only).
 *  SPL Marten Hills pad: their UWIs say W5 (≈ -117.8°) while the same pad's other wells and their names say W4 (≈ -113.8°). */
const BAD_COORDS = new Set(["2026-11-27_18-54-27_rarmourattelusdotnet", "2026-10-29_18-47-43_rarmourattelusdotnet"]);
const MERIDIANS: Record<number, number> = { 1: -97.4579, 2: -102, 3: -106, 4: -110.005, 5: -114, 6: -118 };
const DLS = /(?:\d{3}\/)?(\d{1,2})-(\d{1,2})-(\d{1,3})-(\d{1,2})\s*-?\s*W(\d)/i;

/** Rough position of an Alberta/Saskatchewan/Manitoba DLS location (township/range/meridian), or null. */
export function dlsPosition(text: string): { lat: number; lon: number } | null {
  const m = DLS.exec(text || "");
  if (!m) return null;
  const twp = Number(m[3]), rge = Number(m[4]), mer = Number(m[5]);
  if (!MERIDIANS[mer] || twp < 1 || twp > 130 || rge < 1 || rge > 34) return null;
  const lat = 49 + (twp - 0.5) * 0.08684;
  const lon = MERIDIANS[mer] - ((rge - 0.5) * 9.656) / (111.32 * Math.cos((lat * Math.PI) / 180));
  return { lat, lon };
}
/** The well's surface position for the map, or null when there is none or it fails the checks: inside western Canada, and
 *  (when the UWI is a DLS location) within about 35 km north-south / 50 km east-west of where that UWI says it is. */
export function mapPosition(row: Pick<WellRow, "id" | "lat" | "lon" | "lsd">): { lat: number; lon: number } | null {
  const { lat, lon } = row;
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) || BAD_COORDS.has(row.id)) return null;
  if (lat < 48.9 || lat > 60.1 || lon < -125 || lon > -94) return null;
  const want = dlsPosition(row.lsd);
  if (want && (Math.abs(want.lat - lat) > 0.3 || Math.abs(want.lon - lon) > 0.75)) return null;
  return { lat, lon };
}

/** "n,e;n,e" (metres) → points. Bad pairs are dropped. */
export function decodePath(text: string): [number, number][] {
  return String(text || "").split(";").map((pair) => pair.split(",").map(Number) as [number, number])
    .filter((p) => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}
/** Metres north/east of the surface → [lon, lat] (same flat-earth step as the Overview map tile). */
export function toLngLat(lat: number, lon: number, [n, e]: [number, number]): [number, number] {
  return [lon + e / (111320 * Math.cos((lat * Math.PI) / 180)), lat + n / 111320];
}
export type RawGeoWell = { id?: unknown; legs?: unknown };

function isRawGeoArray(value: unknown): value is RawGeoWell[] {
  return Array.isArray(value) && value.length > 0;
}

export function parseGeoBundle(wells: unknown): GeoIndex {
  const out: GeoIndex = new Map();
  const list = Array.isArray(wells) ? (wells as RawGeoWell[]) : [];
  for (const w of list) {
    if (typeof w?.id !== "string" || !Array.isArray(w.legs)) continue;
    const legs = (w.legs as { i?: unknown; md?: unknown; p?: unknown }[])
      .map((l) => ({ i: Number(l.i) || 0, md: Number.isFinite(Number(l.md)) && l.md != null ? Number(l.md) : null, pts: decodePath(String(l.p ?? "")) }))
      .filter((l) => l.pts.length >= 2);
    if (legs.length) out.set(w.id, legs);
  }
  return out;
}

let geoCache: { version: string; index: GeoIndex } | null = null;
let geoLoad: Promise<GeoIndex> | null = null;

/** Lazy-loaded wellbore legs, cached in IndexedDB keyed by meta.geoVersion.
 *  Pass `meta` when already loaded by loadIndex() to skip an extra Firestore meta read. */
export function loadGeo(meta?: IndexMeta | null): Promise<GeoIndex> {
  if (plannerReadOnly()) {
    if (!geoLoad) {
      geoLoad = plannerGeo().then((wells) => parseGeoBundle(wells));
      geoLoad.catch(() => { geoLoad = null; });
    }
    return geoLoad;
  }
  if (geoCache && meta?.geoVersion && geoCache.version === meta.geoVersion) {
    return Promise.resolve(geoCache.index);
  }
  if (!geoLoad) {
    geoLoad = (async () => {
      const cached = await readCachedBundle<RawGeoWell[]>("geo", isRawGeoArray);
      let resolvedMeta = meta && meta.geoVersion && meta.geoPath ? meta : null;
      if (!resolvedMeta) {
        try {
          resolvedMeta = await loadIndexMeta();
        } catch (err) {
          if (cached) {
            const parsed = parseGeoBundle(cached.data);
            geoCache = { version: cached.version, index: parsed };
            return parsed;
          }
          throw err;
        }
      }
      const targetVersion = resolvedMeta?.geoVersion || "";
      const targetPath = resolvedMeta?.geoPath || "";
      if (geoCache && targetVersion && geoCache.version === targetVersion) return geoCache.index;
      if (cached && targetVersion && cached.version === targetVersion) {
        const parsed = parseGeoBundle(cached.data);
        geoCache = { version: cached.version, index: parsed };
        return parsed;
      }
      if (!targetPath) {
        if (cached) {
          const parsed = parseGeoBundle(cached.data);
          geoCache = { version: cached.version, index: parsed };
          return parsed;
        }
        throw Object.assign(new Error("No geo bundle path"), { code: "unavailable" });
      }
      const raw = await fetchJsonBundle<RawGeoWell[]>(targetPath, 30_000);
      if (!isRawGeoArray(raw)) throw Object.assign(new Error("Empty geo bundle"), { code: "unavailable" });
      const parsed = parseGeoBundle(raw);
      const version = targetVersion || String(Date.now());
      geoCache = { version, index: parsed };
      await writeCachedBundle("geo", { version, data: raw });
      return parsed;
    })();
    geoLoad.finally(() => { geoLoad = null; });
  }
  return geoLoad;
}

/** Clears in-memory geo cache (called on logout). */
export function clearGeoMemoryCache() {
  geoCache = null;
  geoLoad = null;
}
