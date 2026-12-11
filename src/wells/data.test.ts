import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ meta: vi.fn(), pages: vi.fn() }));
vi.mock("../core/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})), doc: vi.fn(() => ({})), getDoc: vi.fn(), getDocs: vi.fn(), onSnapshot: vi.fn(),
  getDocFromServer: server.meta, getDocsFromServer: server.pages,
}));
import { checkIndexPages, loadIndex, retried, withTimeout } from "./data";

const metaSnap = (version: string, pages: number, count: number) => ({ exists: () => true, data: () => ({ version, pages, count, meta: true }) });
const pagesSnap = (n: number, perPage: number) => ({ size: n, docs: Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(3, "0"), data: () => ({ rows: Array.from({ length: perPage }, (_, j) => ({ id: `${i}-${j}` })) }) })) });

describe("wells index load", () => {
  beforeEach(() => { vi.useFakeTimers(); server.meta.mockReset(); server.pages.mockReset(); });
  afterEach(() => vi.useRealTimers());

  it("treats a short or empty answer as an error, never as the list", () => {
    const meta = { version: "1", builtAt: "", count: 100, pages: 2 };
    expect(() => checkIndexPages(0, meta)).toThrow();
    expect(() => checkIndexPages(50, meta)).toThrow();
    expect(() => checkIndexPages(100, meta)).not.toThrow();
  });
  it("withTimeout turns a stalled call into a retryable error", async () => {
    const stalled = withTimeout(new Promise<never>(() => {}), 1000);
    const caught = stalled.catch((e) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(((await caught) as { code: string }).code).toBe("deadline-exceeded");
  });
  it("retried tries again and then gives up", async () => {
    const ok = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue("done");
    const p = retried(ok, 3, 10); await vi.advanceTimersByTimeAsync(50);
    expect(await p).toBe("done");
    const bad = vi.fn().mockRejectedValue(new Error("nope"));
    const q = retried(bad, 2, 10).catch((e) => e); await vi.advanceTimersByTimeAsync(50);
    expect((await q as Error).message).toBe("nope"); expect(bad).toHaveBeenCalledTimes(2);
  });
  it("an offline (empty) answer is retried and not kept; the next good answer becomes the list", async () => {
    server.meta.mockResolvedValue(metaSnap("v1", 2, 4));
    server.pages.mockResolvedValueOnce(pagesSnap(0, 0)).mockResolvedValueOnce(pagesSnap(0, 0)).mockResolvedValueOnce(pagesSnap(0, 0));
    const first = loadIndex().catch((e) => e); await vi.advanceTimersByTimeAsync(20_000);
    expect(await first).toBeInstanceOf(Error);
    server.pages.mockResolvedValue(pagesSnap(2, 2));
    const second = loadIndex(); await vi.advanceTimersByTimeAsync(20_000);
    expect((await second).rows).toHaveLength(4);
    server.pages.mockClear();
    expect((await loadIndex()).rows).toHaveLength(4); expect(server.pages).not.toHaveBeenCalled();
  });
});
