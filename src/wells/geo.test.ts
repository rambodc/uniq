import { beforeEach, describe, expect, it, vi } from "vitest";

const geoMocks = vi.hoisted(() => ({
  fetchJsonBundle: vi.fn(),
  loadIndexMeta: vi.fn(),
  cacheStore: new Map<string, unknown>(),
}));

vi.mock("./data", () => ({
  fetchJsonBundle: geoMocks.fetchJsonBundle,
  loadIndexMeta: geoMocks.loadIndexMeta,
}));
vi.mock("./wellsCache", () => ({
  readCachedBundle: vi.fn(async (key: string) => geoMocks.cacheStore.get(key) ?? null),
  writeCachedBundle: vi.fn(async (key: string, entry: { version: string; data: unknown }) => {
    geoMocks.cacheStore.set(key, { schemaVersion: 1, savedAt: Date.now(), ...entry });
    return true;
  }),
}));

import { clearGeoMemoryCache, decodePath, dlsPosition, loadGeo, mapPosition, parseGeoBundle, statusKey, toLngLat } from "./geo";

const row = (o: Partial<{ id: string; lat: number | null; lon: number | null; lsd: string }>) => ({ id: "w1", lat: 54.22969, lon: -110.42703, lsd: "100/05-32-060-03W4/00", ...o });

describe("wells map geo", () => {
  beforeEach(() => {
    geoMocks.fetchJsonBundle.mockReset();
    geoMocks.loadIndexMeta.mockReset();
    geoMocks.cacheStore.clear();
    clearGeoMemoryCache();
  });

  it("keeps good coordinates", () => {
    expect(mapPosition(row({}))).toEqual({ lat: 54.22969, lon: -110.42703 });
    expect(mapPosition(row({ lsd: "" }))).not.toBeNull();
  });
  it("skips missing, out-of-area and UWI-mismatched coordinates", () => {
    expect(mapPosition(row({ lat: null }))).toBeNull();
    expect(mapPosition(row({ lat: 0, lon: 0 }))).toBeNull();
    expect(mapPosition(row({ lat: 45, lon: -75 }))).toBeNull();
    expect(mapPosition(row({ lat: 55.79369, lon: -111.04415, lsd: "102/04-31-078-07W6/00" }))).toBeNull();
    expect(mapPosition(row({ id: "2026-11-27_18-54-27_rarmourattelusdotnet", lat: 55.34741, lon: -117.79968, lsd: "100/01-29-073-25W5/00" }))).toBeNull();
  });
  it("reads DLS locations", () => {
    const p = dlsPosition("16-25-78-8-W6")!;
    expect(p.lat).toBeCloseTo(55.73, 1);
    expect(p.lon).toBeCloseTo(-119.18, 0);
    expect(dlsPosition("d-012-A/094-H-01")).toBeNull();
  });
  it("decodes legs and converts metres to lng/lat", () => {
    expect(decodePath("0,0;10,-5;x,1")).toEqual([[0, 0], [10, -5]]);
    const [lon, lat] = toLngLat(54, -110, [1113.2, 0]);
    expect(lon).toBe(-110);
    expect(lat).toBeCloseTo(54.01, 5);
    const geo = parseGeoBundle([{ id: "a", legs: [{ i: 0, md: 1400, p: "0,0;100,0" }, { i: 1, md: null, p: "5,5" }] }, { id: 3 }]);
    expect(geo.get("a")).toEqual([{ i: 0, md: 1400, pts: [[0, 0], [100, 0]] }]);
    expect(geo.size).toBe(1);
  });
  it("groups statuses", () => {
    expect(statusKey("active")).toBe("active");
    expect(statusKey("active-pause")).toBe("paused");
    expect(statusKey("completed-reviewed")).toBe("completed");
    expect(statusKey("")).toBe("other");
  });
  it("lazy-loads geo bundle from Storage, caches in IndexedDB, and refreshes on geoVersion bump", async () => {
    const meta1 = { version: "v1", builtAt: "", count: 1, geoVersion: "g1", geoPath: "wellsApp/bundles/geo-g1.json.gz" };
    geoMocks.fetchJsonBundle.mockResolvedValueOnce([{ id: "a", legs: [{ i: 0, md: 1200, p: "0,0;50,50" }] }]);
    const first = await loadGeo(meta1);
    expect(first.get("a")).toHaveLength(1);
    expect(geoMocks.fetchJsonBundle).toHaveBeenCalledTimes(1);

    // Clear memory cache -> should hit IndexedDB without calling fetchJsonBundle
    clearGeoMemoryCache();
    const second = await loadGeo(meta1);
    expect(second.get("a")).toHaveLength(1);
    expect(geoMocks.fetchJsonBundle).toHaveBeenCalledTimes(1);

    // Bump geoVersion -> refetches and overwrites IndexedDB
    const meta2 = { version: "v1", builtAt: "", count: 1, geoVersion: "g2", geoPath: "wellsApp/bundles/geo-g2.json.gz" };
    geoMocks.fetchJsonBundle.mockResolvedValueOnce([{ id: "b", legs: [{ i: 0, md: 2000, p: "0,0;100,0" }] }]);
    const third = await loadGeo(meta2);
    expect(third.has("b")).toBe(true);
    expect(geoMocks.fetchJsonBundle).toHaveBeenCalledTimes(2);
  });
});
