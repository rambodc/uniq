import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  meta: vi.fn(),
  getBlob: vi.fn(),
  cacheStore: new Map<string, unknown>(),
}));

vi.mock("../core/firebase", () => ({ db: {}, storage: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  getDocFromServer: mocks.meta,
}));
vi.mock("firebase/storage", () => ({
  ref: vi.fn((_s, path: string) => ({ fullPath: path })),
  getBlob: (r: { fullPath: string }) => mocks.getBlob(r.fullPath),
}));
vi.mock("./wellsCache", () => ({
  readCachedBundle: vi.fn(async (key: string) => mocks.cacheStore.get(key) ?? null),
  writeCachedBundle: vi.fn(async (key: string, entry: { version: string; meta?: unknown; data: unknown }) => {
    mocks.cacheStore.set(key, { schemaVersion: 1, savedAt: Date.now(), ...entry });
    return true;
  }),
  clearWellsCache: vi.fn(async () => { mocks.cacheStore.clear(); }),
}));

import { clearIndexMemoryCache, loadIndex, retried, withTimeout, type IndexSnapshot, type WellRow } from "./data";
import { clearWellsListState } from "./listState";

const mkRow = (id: string, status = "completed"): WellRow => ({
  id, name: `Well ${id}`, lsd: "", licence: "", operator: "", contractor: "", rig: "", status,
  province: "AB", field: "", formation: "", spud: "", released: "", td: null, lat: null, lon: null,
  reports: 1, firstReport: "", lastReport: "", source: "current",
});
const metaSnap = (version: string, count = 4) => ({
  exists: () => true,
  data: () => ({
    version,
    builtAt: "2026-12-21T13:00:00Z",
    count,
    activePath: `wellsApp/bundles/active-${version}.json.gz`,
    indexPath: `wellsApp/bundles/index-${version}.json.gz`,
  }),
});
const blobOf = (data: unknown) => ({ text: async () => JSON.stringify(data) });

describe("wells index load (A + B + IndexedDB invalidation)", () => {
  beforeEach(() => {
    mocks.meta.mockReset();
    mocks.getBlob.mockReset();
    mocks.cacheStore.clear();
    clearIndexMemoryCache();
  });
  afterEach(() => { vi.useRealTimers(); });

  it("withTimeout turns a stalled call into a retryable error", async () => {
    vi.useFakeTimers();
    const stalled = withTimeout(new Promise<never>(() => {}), 1000);
    const caught = stalled.catch((e) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(((await caught) as { code: string }).code).toBe("deadline-exceeded");
  });

  it("retried tries again and then gives up", async () => {
    vi.useFakeTimers();
    const ok = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue("done");
    const p = retried(ok, 3, 10);
    await vi.advanceTimersByTimeAsync(50);
    expect(await p).toBe("done");
    const bad = vi.fn().mockRejectedValue(new Error("nope"));
    const q = retried(bad, 2, 10).catch((e) => e);
    await vi.advanceTimersByTimeAsync(50);
    expect(((await q) as Error).message).toBe("nope");
    expect(bad).toHaveBeenCalledTimes(2);
  });

  it("cold visit emits active wells first, then hydrates full index and saves to IndexedDB", async () => {
    mocks.meta.mockResolvedValue(metaSnap("v1", 3));
    let resolveFull!: (v: unknown) => void;
    const fullPending = new Promise((res) => { resolveFull = res; });
    mocks.getBlob.mockImplementation((path: string) => {
      if (path.includes("active-v1")) return Promise.resolve(blobOf([mkRow("a1", "active")]));
      return fullPending;
    });

    const events: IndexSnapshot[] = [];
    const loadPromise = loadIndex((snap) => events.push(snap));

    // Wait for active-first emit while full bundle is still in flight
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0].partial).toBe(true);
    expect(events[0].rows.map((r) => r.id)).toEqual(["a1"]);

    resolveFull(blobOf([mkRow("a1", "active"), mkRow("c1"), mkRow("c2")]));
    const result = await loadPromise;
    expect(result.rows).toHaveLength(3);
    expect(events).toHaveLength(2);
    expect(events[1].partial).toBe(false);
    expect(mocks.cacheStore.has("index")).toBe(true);
  });

  it("warm IndexedDB hit emits immediately and skips Storage fetch when meta.version matches", async () => {
    const cachedRows = [mkRow("w1", "active"), mkRow("w2")];
    mocks.cacheStore.set("index", {
      schemaVersion: 1,
      version: "v1",
      savedAt: Date.now(),
      meta: metaSnap("v1", 2).data(),
      data: cachedRows,
    });
    mocks.meta.mockResolvedValue(metaSnap("v1", 2));

    const events: IndexSnapshot[] = [];
    const res = await loadIndex((snap) => events.push(snap));
    expect(events).toHaveLength(1);
    expect(events[0].fromCache).toBe(true);
    expect(res.rows).toEqual(cachedRows);
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("warm IndexedDB hit refreshes seamlessly when meta.version bumps", async () => {
    mocks.cacheStore.set("index", {
      schemaVersion: 1,
      version: "v1",
      savedAt: Date.now(),
      meta: metaSnap("v1", 1).data(),
      data: [mkRow("old")],
    });
    mocks.meta.mockResolvedValue(metaSnap("v2", 2));
    mocks.getBlob.mockResolvedValue(blobOf([mkRow("new1", "active"), mkRow("new2")]));

    const events: IndexSnapshot[] = [];
    const res = await loadIndex((snap) => events.push(snap));
    expect(events).toHaveLength(2);
    expect(events[0].fromCache).toBe(true);
    expect(events[0].rows[0].id).toBe("old");
    expect(events[1].fromCache).toBe(false);
    expect(res.rows.map((r) => r.id)).toEqual(["new1", "new2"]);
    expect((mocks.cacheStore.get("index") as { version: string }).version).toBe("v2");
  });

  it("keeps serving warm cached rows gracefully when offline (meta check fails)", async () => {
    mocks.cacheStore.set("index", {
      schemaVersion: 1,
      version: "v1",
      savedAt: Date.now(),
      meta: metaSnap("v1", 1).data(),
      data: [mkRow("cached1")],
    });
    mocks.meta.mockRejectedValue(new Error("offline"));

    const res = await loadIndex();
    expect(res.rows.map((r) => r.id)).toEqual(["cached1"]);
  });

  it("clearWellsListState (logout) wipes both in-memory and IndexedDB caches", async () => {
    mocks.meta.mockResolvedValue(metaSnap("v1", 1));
    mocks.getBlob.mockResolvedValue(blobOf([mkRow("w1", "active")]));
    await loadIndex();
    expect(mocks.cacheStore.has("index")).toBe(true);

    clearWellsListState();
    expect(mocks.cacheStore.size).toBe(0);

    mocks.getBlob.mockClear();
    await loadIndex();
    expect(mocks.getBlob).toHaveBeenCalled();
  });
});
