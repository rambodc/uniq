import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CACHE_SCHEMA_VERSION,
  MAX_CACHE_AGE_MS,
  clearWellsCache,
  readCachedBundle,
  resetWellsCacheConnection,
  writeCachedBundle,
} from "./wellsCache";

/** Minimal in-memory IDBFactory mock for testing IndexedDB persistence, schema wipes and error fallbacks. */
function makeMemoryIdb(backing = new Map<string, unknown>()) {
  const mkReq = <T,>(run: () => T) => {
    const req: Record<string, unknown> = { result: undefined, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = run();
        (req.onsuccess as (() => void) | null)?.();
      } catch (e) {
        req.error = e;
        (req.onerror as (() => void) | null)?.();
      }
    });
    return req as unknown as IDBRequest<T>;
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    close: () => {},
    onversionchange: null,
    transaction: () => ({
      onerror: null,
      onabort: null,
      objectStore: () => ({
        get: (k: string) => mkReq(() => backing.get(k)),
        put: (v: unknown, k: string) => mkReq(() => { backing.set(k, structuredClone(v)); return k; }),
        delete: (k: string) => mkReq(() => { backing.delete(k); return undefined; }),
        clear: () => mkReq(() => { backing.clear(); return undefined; }),
      }),
    }),
  };
  return {
    backing,
    factory: {
      open: () => {
        const req: Record<string, unknown> = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
        queueMicrotask(() => {
          (req.onupgradeneeded as (() => void) | null)?.();
          (req.onsuccess as (() => void) | null)?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory,
  };
}

describe("wellsCache (IndexedDB)", () => {
  const origIdb = globalThis.indexedDB;
  let backing: Map<string, unknown>;

  beforeEach(() => {
    resetWellsCacheConnection();
    const mem = makeMemoryIdb();
    backing = mem.backing;
    Object.defineProperty(globalThis, "indexedDB", { value: mem.factory, configurable: true, writable: true });
  });

  afterEach(() => {
    resetWellsCacheConnection();
    Object.defineProperty(globalThis, "indexedDB", { value: origIdb, configurable: true, writable: true });
  });

  it("writes and reads a valid cached bundle", async () => {
    const ok = await writeCachedBundle("index", { version: "v1", meta: { count: 2 }, data: [{ id: "w1" }] }, 10_000);
    expect(ok).toBe(true);
    const got = await readCachedBundle<{ id: string }[], { count: number }>("index", Array.isArray, 20_000);
    expect(got).not.toBeNull();
    expect(got?.version).toBe("v1");
    expect(got?.schemaVersion).toBe(CACHE_SCHEMA_VERSION);
    expect(got?.data).toEqual([{ id: "w1" }]);
  });

  it("wipes the entire store when schemaVersion mismatches", async () => {
    backing.set("index", { schemaVersion: CACHE_SCHEMA_VERSION - 1, version: "v0", savedAt: 10_000, data: [{ id: "old" }] });
    backing.set("geo", { schemaVersion: CACHE_SCHEMA_VERSION, version: "g1", savedAt: 10_000, data: [{ id: "a" }] });
    const got = await readCachedBundle("index", Array.isArray, 20_000);
    expect(got).toBeNull();
    expect(backing.size).toBe(0);
  });

  it("drops expired (>7d) and corrupt records", async () => {
    await writeCachedBundle("index", { version: "v1", data: [{ id: "w1" }] }, 10_000);
    expect(await readCachedBundle("index", Array.isArray, 10_000 + MAX_CACHE_AGE_MS + 1)).toBeNull();
    expect(backing.has("index")).toBe(false);

    backing.set("geo", { schemaVersion: CACHE_SCHEMA_VERSION, version: "g1", savedAt: 10_000, data: "not-an-array" });
    expect(await readCachedBundle("geo", Array.isArray, 20_000)).toBeNull();
    expect(backing.has("geo")).toBe(false);
  });

  it("clearWellsCache wipes both index and geo (logout)", async () => {
    await writeCachedBundle("index", { version: "v1", data: [{ id: "w1" }] }, 10_000);
    await writeCachedBundle("geo", { version: "g1", data: [{ id: "w1", legs: [] }] }, 10_000);
    expect(backing.size).toBe(2);
    await clearWellsCache();
    expect(backing.size).toBe(0);
  });

  it("falls back silently when IndexedDB is unavailable or throws (Safari Private Browsing)", async () => {
    resetWellsCacheConnection();
    Object.defineProperty(globalThis, "indexedDB", {
      value: { open: () => { throw new Error("SecurityError"); } },
      configurable: true,
      writable: true,
    });
    expect(await readCachedBundle("index")).toBeNull();
    expect(await writeCachedBundle("index", { version: "v1", data: [] })).toBe(false);
    await expect(clearWellsCache()).resolves.toBeUndefined();
  });
});
