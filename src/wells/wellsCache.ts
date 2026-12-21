/** Persistent IndexedDB cache for Uniq Wells bundles (index + geo).
 *  Uses a single store with fixed keys ("index", "geo") so old versions never accumulate.
 *  Invalidated automatically on:
 *   - version mismatch against wellsApp/main/meta/index (every visit background check)
 *   - CACHE_SCHEMA_VERSION bump (wipes entire store)
 *   - record age > MAX_CACHE_AGE_MS (7 days safety net)
 *   - corrupt / malformed records (deleted on read)
 *   - user logout (clearWellsCache() called from clearWellsListState)
 *  All operations are wrapped in try/catch so Safari Private Browsing or quota errors never break the app. */

export const CACHE_DB_NAME = "uniq-wells-cache";
export const CACHE_STORE_NAME = "bundles";
export const CACHE_SCHEMA_VERSION = 1;
export const MAX_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type CacheKey = "index" | "geo";

export type CachedBundle<T, M = unknown> = {
  schemaVersion: number;
  version: string;
  savedAt: number;
  meta?: M;
  data: T;
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function idbFactory(): IDBFactory | null {
  try {
    return typeof globalThis !== "undefined" && "indexedDB" in globalThis && globalThis.indexedDB ? globalThis.indexedDB : null;
  } catch {
    return null;
  }
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const factory = idbFactory();
  if (!factory) return Promise.resolve(null);
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = factory.open(CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) db.createObjectStore(CACHE_STORE_NAME);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; resolve(null); };
      req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function runTx<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openCacheDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(CACHE_STORE_NAME, mode);
        const req = work(tx.objectStore(CACHE_STORE_NAME));
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }).catch(() => null);
}

/** Reads a cached bundle, validating schemaVersion, age and optional shape validator.
 *  A schemaVersion mismatch wipes the entire store immediately; an expired or corrupt entry is deleted. */
export async function readCachedBundle<T, M = unknown>(
  key: CacheKey,
  validate?: (data: unknown) => data is T,
  now = Date.now(),
): Promise<CachedBundle<T, M> | null> {
  const raw = await runTx<unknown>("readonly", (store) => store.get(key));
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<CachedBundle<T, M>>;
  if (rec.schemaVersion !== CACHE_SCHEMA_VERSION) {
    await clearWellsCache();
    return null;
  }
  const expired = typeof rec.savedAt !== "number" || !Number.isFinite(rec.savedAt) || now - rec.savedAt > MAX_CACHE_AGE_MS || rec.savedAt > now + 60_000;
  const validShape = typeof rec.version === "string" && rec.version.length > 0 && (validate ? validate(rec.data) : rec.data !== undefined);
  if (expired || !validShape) {
    await runTx("readwrite", (store) => store.delete(key));
    return null;
  }
  return rec as CachedBundle<T, M>;
}

/** Atomically overwrites a fixed cache key ("index" or "geo"). Never throws. */
export async function writeCachedBundle<T, M = unknown>(
  key: CacheKey,
  entry: { version: string; meta?: M; data: T },
  now = Date.now(),
): Promise<boolean> {
  const record: CachedBundle<T, M> = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    version: entry.version,
    savedAt: now,
    ...(entry.meta !== undefined ? { meta: entry.meta } : {}),
    data: entry.data,
  };
  const res = await runTx("readwrite", (store) => store.put(record, key));
  return res !== null;
}

/** Wipes all cached Uniq Wells bundles from IndexedDB (called on logout and schema bumps). Never throws. */
export async function clearWellsCache(): Promise<void> {
  await runTx("readwrite", (store) => store.clear());
}

/** Test helper: resets the memoized DB connection handle between tests. */
export function resetWellsCacheConnection() {
  if (dbPromise) {
    dbPromise.then((db) => { try { db?.close(); } catch { /* ignore */ } }).catch(() => {});
  }
  dbPromise = null;
}
