import { describe, expect, it } from "vitest";
import fixture from "./onedoc.fixture.json";
import { expandWell, isOneDoc, rootOf } from "./onedoc";

// The fixture's `main` was produced by the box encoder (inventory-bot/sync/wells/onedoc.mjs) from `docs`.
const docs = fixture.docs as { path: string[]; data: Record<string, unknown> }[];
const at = (...path: string[]) => docs.find((item) => item.path.join("/") === path.join("/"))?.data;

describe("one doc per well", () => {
  it("rebuilds every old subcollection doc exactly", () => {
    const main = fixture.main as Record<string, unknown>;
    expect(isOneDoc(main)).toBe(true);
    const out = expandWell(main);
    expect(out.root).toEqual(at());
    expect(out.reports).toEqual({ r1: at("reports", "r1"), r2: at("reports", "r2") });
    expect(out.inventory.r1).toEqual({ used: at("reports", "r1", "inventory", "used") });
    expect(out.inventory.r2).toEqual({ used: at("reports", "r2", "inventory", "used"), openinitpage: at("reports", "r2", "inventory", "openinitpage") });
    expect(out.groups.products).toEqual({ "Gel · 25 kg": at("products", "Gel · 25 kg") });
    expect(out.groups.documents).toEqual({ "page-000": at("documents", "page-000") });
  });
  it("joins pieces split across the main doc and __part2", () => {
    const main = fixture.main as { x: Record<string, string> } & Record<string, unknown>;
    const text = main.x.reports;
    const head = { ...main, x: { ...main.x, "reports~0": text.slice(0, 40) } } as Record<string, unknown> & { x: Record<string, string> };
    delete head.x.reports;
    const out = expandWell(head, [{ x: { "reports~1": text.slice(40) } }]);
    expect(out.reports.r2).toEqual(at("reports", "r2"));
  });
  it("old layout docs are not treated as packed", () => {
    expect(isOneDoc({ name: "W" })).toBe(false);
    expect(rootOf({ name: "W", x: {}, layout: "onedoc-v1", xParts: [], xBytes: [1] })).toEqual({ name: "W" });
  });
});
