import { describe, expect, it } from "vitest";
import { groupBlockRows, paginateRows, pageCapacity, type RecapRow } from "./pagination";
import type { RecapBlock } from "./types";

const text = (id: string, width?: "full" | "half"): RecapBlock => ({ id, type: "text", heading: id, html: "<p>x</p>", ...(width ? { width } : {}) });
const brk = (id: string): RecapBlock => ({ id, type: "page_break" });

const keysOf = (rows: RecapRow[]) => rows.map((r) => (r.kind === "break" ? "BRK:" + r.id : r.ids.join("+")));
const pageKeys = (pages: ReturnType<typeof paginateRows>) => pages.map((p) => p.rows.map((r) => r.key));

describe("groupBlockRows", () => {
  it("pairs consecutive half-width blocks and keeps full blocks alone", () => {
    const rows = groupBlockRows([text("a"), text("b", "half"), text("c", "half"), text("d", "half"), text("e"), text("f", "half")]);
    expect(keysOf(rows)).toEqual(["a", "b+c", "d", "e", "f"]);
  });

  it("never pairs a half block across a manual page break", () => {
    const rows = groupBlockRows([text("a", "half"), brk("pb"), text("b", "half")]);
    expect(keysOf(rows)).toEqual(["a", "BRK:pb", "b"]);
  });

  it("returns nothing for an empty document", () => {
    expect(groupBlockRows([])).toEqual([]);
  });
});

describe("paginateRows", () => {
  const H = 80; // header height on page 1
  const first = pageCapacity(0, H);
  const rest = pageCapacity(1, H);

  it("gives an empty document a single page", () => {
    const pages = paginateRows({ rows: [], heights: {}, headerHeight: H, blankHeight: 120 });
    expect(pages).toHaveLength(1);
    expect(pages[0].rows).toEqual([]);
  });

  it("flows overflowing rows onto the next page automatically", () => {
    const rows = groupBlockRows(["a", "b", "c", "d", "e", "f"].map((id) => text(id)));
    const heights = Object.fromEntries(rows.map((r) => [r.kind === "row" ? r.key : r.id, 300]));
    const pages = paginateRows({ rows, heights, headerHeight: H });
    expect(pages.length).toBeGreaterThan(1);
    // Every row is placed exactly once, in order.
    expect(pageKeys(pages).flat()).toEqual(["a", "b", "c", "d", "e", "f"]);
    // Page 1 holds fewer rows than later pages because of the header.
    expect(first).toBeLessThan(rest);
    for (const [i, p] of pages.entries()) {
      const last = p.rows[p.rows.length - 1];
      expect(last.top + last.height).toBeLessThanOrEqual(pageCapacity(i, H) + 0.75);
    }
  });

  it("keeps a paired half-width row together (row height = taller half)", () => {
    const rows = groupBlockRows([text("a"), text("l", "half"), text("r", "half")]);
    const heights = { a: first - 100, "l+r": 200 };
    const pages = paginateRows({ rows, heights, headerHeight: H });
    expect(pageKeys(pages)).toEqual([["a"], ["l+r"]]);
  });

  it("starts a new page immediately at a manual page break", () => {
    const rows = groupBlockRows([text("a"), brk("pb"), text("b"), text("c")]);
    const heights = { a: 50, b: 50, c: 50 };
    const pages = paginateRows({ rows, heights, headerHeight: H });
    expect(pageKeys(pages)).toEqual([["a"], ["b", "c"]]);
    expect(pages[1].startedByBreak).toBe("pb");
  });

  it("keeps a blank sheet between two consecutive manual breaks", () => {
    const rows = groupBlockRows([text("a"), brk("p1"), brk("p2"), text("b")]);
    const pages = paginateRows({ rows, heights: { a: 50, b: 50 }, headerHeight: H });
    expect(pageKeys(pages)).toEqual([["a"], [], ["b"]]);
  });

  it("drops a trailing blank sheet from a manual break at the very end", () => {
    const rows = groupBlockRows([text("a"), brk("pb")]);
    const pages = paginateRows({ rows, heights: { a: 50 }, headerHeight: H });
    expect(pageKeys(pages)).toEqual([["a"]]);
  });

  it("places a single oversized row on its own page, scaled to fit, without looping", () => {
    const rows = groupBlockRows([text("a"), text("big"), text("b")]);
    const heights = { a: 100, big: rest * 3, b: 100 };
    const pages = paginateRows({ rows, heights, headerHeight: H });
    expect(pageKeys(pages)).toEqual([["a"], ["big"], ["b"]]);
    const big = pages[1].rows[0];
    expect(big.scale).toBeLessThan(1);
    expect(big.height * big.scale).toBeLessThanOrEqual(rest + 0.75);
  });

  it("does not push a row that fits exactly onto the next page", () => {
    const rows = groupBlockRows([text("a")]);
    const pages = paginateRows({ rows, heights: { a: first }, headerHeight: H });
    expect(pages).toHaveLength(1);
  });
});
