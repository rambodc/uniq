import { describe, expect, it } from "vitest";
import { addRecent, agoLabel, cleanRecent, RECENT_MAX } from "./recent";

describe("recently viewed wells", () => {
  it("puts the newest first, one entry per well, at most ten", () => {
    let list = cleanRecent([]);
    for (let i = 0; i < 14; i++) list = addRecent(list, `w${i}`, false, 1000 + i);
    expect(list).toHaveLength(RECENT_MAX);
    expect(list[0].id).toBe("w13");
    list = addRecent(list, "w5", false, 5000);
    expect(list[0].id).toBe("w5");
    expect(list.filter((x) => x.id === "w5")).toHaveLength(1);
  });
  it("keeps the opened mark once a well was opened", () => {
    let list = addRecent([], "a", true, 1);
    list = addRecent(list, "a", false, 2);
    expect(list[0]).toEqual({ id: "a", at: 2, opened: true });
  });
  it("drops bad entries and duplicates from stored data", () => {
    expect(cleanRecent([{ id: "a", at: 1 }, { id: "", at: 2 }, { id: "a", at: 3, opened: true }, null, { at: 4 }, "x"])).toEqual([{ id: "a", at: 3, opened: true }]);
    expect(cleanRecent({ items: [] })).toEqual([]);
  });
  it("labels times", () => {
    const now = Date.parse("2026-12-09T20:00:00Z");
    expect(agoLabel(now - 10_000, now)).toBe("just now");
    expect(agoLabel(now - 4 * 60_000, now)).toBe("4 min ago");
    expect(agoLabel(now - 3 * 3600_000, now)).toBe("3 h ago");
    expect(agoLabel(now - 30 * 3600_000, now)).toBe("Yesterday");
    expect(agoLabel(now - 5 * 86400_000, now)).toBe("5 days ago");
  });
});
